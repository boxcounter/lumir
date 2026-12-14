import { expect, test, type Page } from "@playwright/test";
import { expectScreenshot } from "./expect-screenshot";
import { readFileSync } from "node:fs";
import { configApplied, stubTauri } from "./tauri-stub";
import { readDocument } from "./parity-checks";
import { HighlightStyle } from "@codemirror/language";
import { highlightTree } from "@lezer/highlight";
import { highlightCode, LANGUAGES, TOKEN_GROUPS, tokenClassOf } from "../../../src/preview/code";
import type { CodeLanguage } from "../../../src/preview/attachments";
// Guards: openspec:editor-live-preview/Markdown 渲染保真（分隔线 / 围栏代码着色 / 引用内列表）
// Guards: openspec:editor-live-preview/JSON 键名与值分色
// Guards: openspec:editor-live-preview/YAML 代码块的键名配色
// Guards: openspec:editor-live-preview/代码文件的结构解析（语言分层注册表）
// Guards: openspec:editor-live-preview/折行渲染与代码块横滚容器
// Guards: openspec:editor-live-preview/折行口径与配置来源
// Guards: openspec:editor-live-preview/折行开关的瞬态口径

// 代码块着色（M138）：markdown 文档内的围栏代码块按 info string 走 legacy-modes
// 流式 parser。配色只用四个语法高亮 token（--tk-k/s/n/c，与 editor.ts 的 code 模式
// 逐 role 同值）——restyle 起不再借用 callout 色，见 src/preview/theme.ts 的 `.cm-lp-tok-*`。
const source = readFileSync(new URL("../fixtures/render-codeblock/languages.md", import.meta.url), "utf8");

const COLOR = {
  keyword: "rgb(58, 95, 205)", // --tk-k（关键字）
  property: "rgb(58, 95, 205)", // --tk-k（属性名：与关键字同色，键与字符串值仍不同色）
  type: "rgb(58, 95, 205)", // --tk-k（类型 / 标签）
  string: "rgb(44, 122, 77)", // --tk-s（字符串）
  literal: "rgb(160, 110, 15)", // --tk-n（数字 / atom）
  comment: "rgb(169, 167, 155)", // --tk-c（注释）
  text: "rgb(33, 32, 26)", // --text（正文）
};
const ALLOWED = new Set(Object.values(COLOR));

async function open(page: Page): Promise<void> {
  await stubTauri(page, {
    entries: [{ path: "languages.md", kind: "file", size: source.length, mtime_ms: 0 }],
    files: { "languages.md": source },
  });
  await page.goto("/");
  await page.locator('.ft-row[title="languages.md"]').click();
  await expect(page.locator(".cm-lp-tok-keyword").first()).toBeVisible();
}

/** 某一行上带 token 类的 span（文本 / 类名 / 计算色）。 */
async function tokenSpans(page: Page, lineNeedle: string) {
  return page.locator(".cm-line", { hasText: lineNeedle }).first().evaluate((el) =>
    [...el.querySelectorAll<HTMLElement>("span[class*='cm-lp-tok-']")].map((span) => ({
      text: span.textContent ?? "",
      cls: span.className,
      color: getComputedStyle(span).color,
    })),
  );
}

test("token 划分：语言识别、别名归一、未知与无标识降级", () => {
  // rust：关键字/注释/字符串/数字四类都出
  const rust = highlightCode(`// 注释\nfn main() {\n  let total = 42;\n  println!("hello");\n}`, "rust");
  const classes = new Set(rust.map((token) => token.cls));
  expect(classes).toContain("cm-lp-tok-keyword");
  expect(classes).toContain("cm-lp-tok-comment");
  expect(classes).toContain("cm-lp-tok-string");
  expect(classes).toContain("cm-lp-tok-literal");
  // 相邻同类 token 合并成一个区间（`"hello"` 是单个区间，不切成三段）
  const string = rust.find((token) => token.cls === "cm-lp-tok-string");
  expect(string).toBeDefined();

  // fenced 常见别名归一
  const aliased = ["js", "ts", "tsx", "bash", "sh", "py", "yml", "rs"];
  for (const alias of aliased) {
    expect(highlightCode(`const x = 1; // c\necho "hi"\nname: value`, alias).length, alias).toBeGreaterThan(0);
  }

  // 未收录语言、空 info、mermaid（走自己的 widget）一律不着色
  for (const info of ["text", "", "  ", "mermaid", "brainfuck-nope", "vue"]) {
    expect(highlightCode(`fn main() { let x = 1; }`, info), JSON.stringify(info)).toEqual([]);
  }

  // 超大块不着色（O(块长) 扫描 + 编辑期每次击键重算，会打破 1MB 打开预算）
  expect(highlightCode("x".repeat(64 * 1024 + 1), "rust")).toEqual([]);
  expect(highlightCode("x".repeat(1024), "rust").length).toBe(0); // 纯文本无法识别 token
});

// M147 的不变量：json 的键恒取属性色、字符串值恒不与键同色。输入维度扫一遍——嵌套层级、
// 数组内对象、空对象/空数组、单行紧凑、纯数字键、中文键、含点/冒号/空格/转义引号的键——
// 只钉一个 fixture 只能证明那个案例被修好（渲染缺陷合同先行的属性测试要求）。
test("json 键着色不变量：任意形状的 json，键取属性色、字符串值取字符串色", () => {
  const cases: Array<{ doc: string; keys: string[]; strings: string[] }> = [
    { doc: `{"name": "lumir", "count": 3, "ok": true, "nothing": null}`, keys: ['"name"', '"count"', '"ok"', '"nothing"'], strings: [] },
    { doc: `{\n  "name": "lumir",\n  "nested": { "inner": "deep" },\n  "list": [{ "a": "b" }]\n}`, keys: ['"name"', '"nested"', '"inner"', '"list"', '"a"'], strings: ['"lumir"', '"deep"', '"b"'] },
    { doc: `{"123": "digits", "中文键": "unicode"}`, keys: ['"123"', '"中文键"'], strings: ['"digits"', '"unicode"'] },
    { doc: `{"a.b": "v", "a:b": "w", "a b": "x"}`, keys: ['"a.b"', '"a:b"', '"a b"'], strings: ['"v"', '"w"', '"x"'] },
    { doc: `{"esc\\"q": "v"}`, keys: [`"esc\\"q"`], strings: ['"v"'] },
    { doc: `{"empty": {}, "arr": []}`, keys: ['"empty"', '"arr"'], strings: [] },
    { doc: `[{"k": "v"}, {"k2": 2}]`, keys: ['"k"', '"k2"'], strings: ['"v"'] },
  ];
  for (const { doc, keys, strings } of cases) {
    const tokens = highlightCode(doc, "json");
    const classesOf = (text: string) => tokens.filter((token) => doc.slice(token.from, token.to) === text).map((token) => token.cls);
    for (const key of keys) {
      const classes = classesOf(key);
      expect(classes.length, `${doc} 的键 ${key} 未被着色`).toBeGreaterThan(0);
      for (const cls of classes) expect(cls, `${doc} 的键 ${key}`).toContain("cm-lp-tok-property");
    }
    for (const value of strings) {
      const classes = classesOf(value);
      expect(classes.length, `${doc} 的值 ${value} 未被着色`).toBeGreaterThan(0);
      for (const cls of classes) {
        expect(cls, `${doc} 的值 ${value}`).toContain("cm-lp-tok-string");
        expect(cls, `${doc} 的值 ${value} 被当成了键`).not.toContain("cm-lp-tok-property");
      }
    }
  }
  // javascript/typescript 的字符串键不跟着变（同一条 objprop 分支，但那里字符串色才是对的）
  const js = highlightCode(`const a = {"name": "lumir"};`, "javascript");
  const jsKey = js.filter((token) => `const a = {"name": "lumir"};`.slice(token.from, token.to) === '"name"');
  expect(jsKey.length).toBeGreaterThan(0);
  for (const token of jsKey) expect(token.cls).toBe("cm-lp-tok-string");
});

// ---------------------------------------------------------------------------
// M179：yaml 的键名配色（方案 A——只把 legacy yaml mode 的 `atom` 改取属性名色）。
// 修前现场：`atom` 落在 TOKEN_GROUPS 的 literal 组，而 `mode/yaml.js:77` 的 `return "atom"`
// 是该文件里唯一一处、只由映射键分支产出——键因此与数字、布尔同色，整块只出一种颜色。
// 契约与 json 同族（见「JSON 键名与值分色」）：键的语义是属性名，取属性色。
// ---------------------------------------------------------------------------

/** 逐 token 的 (原文, 类名)：原文按 token 边界切——yaml mode 的键正则吃前导缩进，故匹配一律先 trim。 */
function tokenList(doc: string, info: string): Array<{ text: string; cls: string }> {
  return highlightCode(doc, info).map((token) => ({ text: doc.slice(token.from, token.to), cls: token.cls }));
}

/** 某段原文命中的全部类名（trim 后逐字相等）；空数组 = 该文本没被着色。 */
function classesOf(tokens: Array<{ text: string; cls: string }>, text: string): string[] {
  return tokens.filter((token) => token.text.trim() === text).map((token) => token.cls);
}

test("yaml 键着色不变量：任意形态的键取属性色、MUST NOT 落字面量色", () => {
  // 输入维度扫一遍而不是只钉一个 fixture（REVIEW.md 「断言等价于子串」条：单案例只能证明那个案例被修好）。
  // 形态取自可触及语料与 vault 语料的 `Weekly/README.md`（`dimensions:` 那张表）：顶层键、
  // 嵌套键、序列项内的键、多词键、含 `-` / `.` / `/` / `+` 的键、非 ASCII 键。
  const cases: Array<{ doc: string; keys: string[] }> = [
    { doc: `dimensions:\n  - name: North\n    key: north\n    source: weekly\n`, keys: ["dimensions", "name", "key", "source"] },
    { doc: `outer:\n  inner:\n    deepest: 1\n`, keys: ["outer", "inner", "deepest"] },
    { doc: `- name: North\n  key: north\n`, keys: ["name", "key"] },
    { doc: `Product line: Example Reader\n`, keys: ["Product line"] },
    { doc: `priority-impact: x\na.b: y\nc/d: z\ne+f: g\n`, keys: ["priority-impact", "a.b", "c/d", "e+f"] },
    { doc: `类别: 1\n名字: 备忘录\n`, keys: ["类别", "名字"] },
  ];
  for (const { doc, keys } of cases) {
    const tokens = tokenList(doc, "yaml");
    for (const key of keys) {
      const classes = classesOf(tokens, key);
      expect(classes.length, `${JSON.stringify(doc)} 的键 ${key} 未被着色`).toBeGreaterThan(0);
      for (const cls of classes) {
        expect(cls, `${JSON.stringify(doc)} 的键 ${key}`).toContain("cm-lp-tok-property");
        expect(cls, `${JSON.stringify(doc)} 的键 ${key} 落了字面量色`).not.toContain("cm-lp-tok-literal");
      }
    }
  }
});

test("yaml 的 token 分工：键取属性色，字符串 / 布尔 / 数字 / 注释各归其色且不被牵连", () => {
  const doc = `name: 'quoted'\ncount: 12\nflag: true\n# 注释\ndescription: 未加引号的标量\nlist:\n  - a\n`;
  const tokens = tokenList(doc, "yaml");
  // 键：五个形态各验一次（序列项内的 `name` 与顶层 `name` 同形，由上一用例的独立文档覆盖）
  for (const key of ["name", "count", "flag", "description", "list"]) {
    expect(classesOf(tokens, key), `键 ${key}`).toEqual(["cm-lp-tok-property"]);
  }
  // 值：字符串 / 数字 / 布尔 / 注释
  expect(classesOf(tokens, "'quoted'"), "字符串值").toEqual(["cm-lp-tok-string"]);
  expect(classesOf(tokens, "12"), "数字值").toEqual(["cm-lp-tok-literal"]);
  expect(classesOf(tokens, "true"), "布尔值").toEqual(["cm-lp-tok-keyword"]);
  expect(classesOf(tokens, "# 注释"), "注释").toEqual(["cm-lp-tok-comment"]);
  // 未加引号的标量值与结构符号（`-` / `:`）本就不产出 token——修键名不改变这条既有边界
  expect(classesOf(tokens, "未加引号的标量"), "未加引号的标量值").toEqual([]);
  expect(classesOf(tokens, "a"), "序列里的标量值").toEqual([]);
  // 已知边界（spec 里单列一条 scenario）：带引号的键走 yaml mode 的引号分支、产出 `string`
  // token——与引号值同一个 token 名，token 名层面分不开键与值，故它仍取字符串色。要分开须改
  // vendored parser 的词法，本 change 非目标（design §6 有同一行）。
  expect(classesOf(tokenList(`"quoted key": v\n`, "yaml"), '"quoted key"'), "带引号的键").toEqual(["cm-lp-tok-string"]);
});

test("yml 与 yaml 逐 token 相同；yaml 的 atom 不外溢到 toml / json / javascript", () => {
  const doc = `dimensions:\n  - name: North\n    key: north\n`;
  // 别名归一：同一段代码两个 info string 得到逐 token 相同的 from / to / cls
  expect(highlightCode(doc, "yml")).toEqual(highlightCode(doc, "yaml"));

  // toml 的 `atom`（表头 / 布尔 / 日期）取色不变，仍是字面量色——tokenTable 只挂在 yaml 项上
  const tomlDoc = `[[hooks]]\nevent = 'PreToolUse'\nenabled = true\nretries = 3\nsince = 1979-05-27\n# 注释\n`;
  const toml = tokenList(tomlDoc, "toml");
  expect(classesOf(toml, "[[hooks]]"), "toml 表头").toEqual(["cm-lp-tok-literal"]);
  expect(classesOf(toml, "true"), "toml 布尔").toEqual(["cm-lp-tok-literal"]);
  expect(classesOf(toml, "1979-05-27"), "toml 日期").toEqual(["cm-lp-tok-literal"]);
  expect(classesOf(toml, "event"), "toml 键").toEqual(["cm-lp-tok-property"]);
  expect(classesOf(toml, "'PreToolUse'"), "toml 字符串").toEqual(["cm-lp-tok-string"]);
  expect(classesOf(toml, "3"), "toml 数字").toEqual(["cm-lp-tok-literal"]);
  expect(classesOf(toml, "# 注释"), "toml 注释").toEqual(["cm-lp-tok-comment"]);

  // json / javascript 的键口径不跟着变（json 键属性色、js 字符串键字符串色）。
  // json 键同时带 string 与 propertyName 两个 tag、类名因此是多类并存，故按 includes 判而不是值相等。
  const jsonKey = classesOf(tokenList(`{"name": "lumir"}`, "json"), '"name"');
  expect(jsonKey.length, "json 键未被着色").toBeGreaterThan(0);
  for (const cls of jsonKey) expect(cls, "json 键").toContain("cm-lp-tok-property");
  const jsKey = classesOf(tokenList(`const a = {"name": "lumir"};`, "javascript"), '"name"');
  expect(jsKey.length, "js 键未被着色").toBeGreaterThan(0);
  for (const cls of jsKey) {
    expect(cls, "js 键").toContain("cm-lp-tok-string");
    expect(cls, "js 键").not.toContain("cm-lp-tok-property");
  }

  // 缓存按语言分流（classOf 的缓存键含语言名）：同一个 token 名在两个语言下必须互不串味。
  // 先 yaml 再 toml 再 yaml，两侧读数都不许变——缓存若不按语言分键，第二次读会拿到第一次的类名。
  const yamlAgain = tokenList(doc, "yaml");
  expect(classesOf(yamlAgain, "name")[0]).toBe("cm-lp-tok-property");
  expect(classesOf(tokenList(tomlDoc, "toml"), "true")).toEqual(["cm-lp-tok-literal"]);
  expect(classesOf(tokenList(doc, "yaml"), "name")[0]).toBe("cm-lp-tok-property");
});

test("yaml / toml 的着色边界：超上限、无键的纯列表、未收录语言", () => {
  // 先给正观测：有键的 yaml 块确实产出 token（否则下面的负向断言在空集上空转，REVIEW.md 「读不到当成空」条）
  expect(classesOf(tokenList(`k: v\n`, "yaml"), "k")).toEqual(["cm-lp-tok-property"]);

  // 超过单一代码块上限（64 KiB）即回落纯文本，与语言无关
  const bigYaml = `k: v\n`.repeat(14000); // 70000 字符 > 64 KiB
  const bigToml = `k = 1\n`.repeat(14000);
  expect(bigYaml.length).toBeGreaterThan(64 * 1024);
  expect(bigToml.length).toBeGreaterThan(64 * 1024);
  expect(highlightCode(bigYaml, "yaml"), "超大 yaml 块").toEqual([]);
  expect(highlightCode(bigToml, "toml"), "超大 toml 块").toEqual([]);
  // 同一段内容在阈值内着色、超阈值不着色，差别只来自长度而不是语言或内容
  expect(highlightCode(bigYaml.slice(0, 64 * 1024), "yaml").length).toBeGreaterThan(0);

  // 无键的纯列表块：parser 只给 `meta` 与 `null`，整块不出 token（yaml mode 的能力边界，两侧一致）
  expect(highlightCode(`- a\n- b\n`, "yaml"), "无键的纯列表").toEqual([]);

  // 未收录语言与无 info 围栏保持纯文本
  for (const info of ["", "  ", "brainfuck-nope", "toml-lite", ".yml"]) {
    expect(highlightCode(`k: v\n`, info), JSON.stringify(info)).toEqual([]);
  }
});

// ---------------------------------------------------------------------------
// M375：rust 字符 / 字节字符字面量在围栏里不着色（与 code 模式的 parity 缺口）修复。
// 不变量条款：openspec/specs/editor-live-preview/spec.md「Markdown 渲染保真」第 2 款——
// 同一段代码经围栏渲染与整文件（code 模式）打开时 SHALL 得到同一套 tag 与配色，
// MUST NOT 出现两侧漂移。根因：tagsForStyle 遇「modifier 开头的复合 token 名」（rust
// simpleMode 的 `string.special` 经 legacy-modes 的 asToken 点号→空格后成 "string special"）
// 整条丢 tag；CM6 的 createTokenType 只 console 警告并保留其余名字段。修复 = 与 CM6
// 同语义逐名字段独立结算、跳 part 不丢整条（finding
// .tower/comms/findings/20260917-worker-jsonhl-bug-tag-token-rust-code.md 的建议 diff）。
// ---------------------------------------------------------------------------

/** code 模式参照读数：同一语言实例交给 CM6 自己的 parser + highlightTree（code 模式
 *  走的就是这条路径），类名映射与围栏侧同一份（TOKEN_GROUPS + tokenClassOf 单一来源）。
 *  相邻同类合并后再比——围栏侧 tokenize 与 CM6 stream parser 各自有 merge 口径。 */
function codeModeTokens(doc: string, name: CodeLanguage): Array<{ from: number; to: number; cls: string }> {
  const tree = LANGUAGES[name].parser.parse(doc);
  const style = HighlightStyle.define(TOKEN_GROUPS.map((group) => ({ tag: group.tags, class: tokenClassOf(group.role) })));
  const tokens: Array<{ from: number; to: number; cls: string }> = [];
  highlightTree(tree, style, (from, to, cls) => {
    const last = tokens[tokens.length - 1];
    if (last && last.to === from && last.cls === cls) last.to = to;
    else tokens.push({ from, to, cls });
  });
  return tokens;
}

test("rust 着色 parity 不变量：围栏与 code 模式对任意构造产出逐 token 相同（含 string.special 复合 token）", () => {
  // 输入维度扫 rust 的着色构造面（合同先行：只钉 `'a'` 一个案例只能证明那个案例被修好）：
  // 字符字面量（含转义）、字节字符字面量、普通与 raw 字符串、生命周期、属性标注、宏调用、
  // 数字、注释——外加一段多行综合块。
  const cases = [
    `let c = 'a';`,
    `let esc = '\\n';`,
    `let b = b'x';`,
    `let s = "str";`,
    `let raw = r#"raw "inner" tail"#;`,
    `fn first<'a>(x: &'a str) -> &'a str { x }`,
    `#[derive(Debug)]\nstruct S { field: i32 }`,
    `fn main() {\n    let total = 42;\n    println!("hello", total); // 注释\n}`,
  ];
  for (const doc of cases) {
    expect([...highlightCode(doc, "rust")], JSON.stringify(doc)).toEqual(codeModeTokens(doc, "rust"));
  }
  // 正观测（REVIEW.md 「读不到当成空」条：负向断言不得在空集上空转）：两侧都把字符 / 字节字符字面量
  // 染成字符串色，上面的逐 token 相等不是在「两边都不着色」上通过
  for (const [doc, literal] of [[`let c = 'a';`, "'a'"], [`let b = b'x';`, "b'x'"]] as const) {
    expect(classesOf(tokenList(doc, "rust"), literal), `${doc} 的字符字面量在围栏里未被着色`).toEqual(["cm-lp-tok-string"]);
    const reference = codeModeTokens(doc, "rust").filter((token) => doc.slice(token.from, token.to) === literal);
    expect(reference.map((token) => token.cls), `${doc} 的字符字面量在 code 模式未被着色`).toEqual(["cm-lp-tok-string"]);
  }
});

test("≥5 种语言着色，未知/无标识保持纯文本，配色不越出 editorial token", async ({ page }) => {
  await open(page);

  // 每种语言至少一处 token 落色；这里同时钉住「哪一类 token 取哪个 token 色」
  const cases: Array<[string, string, string, string]> = [
    ["fn main() -> i32", "fn", "cm-lp-tok-keyword", COLOR.keyword],
    ["let total = 42", "42", "cm-lp-tok-literal", COLOR.literal],
    ["// 注释", "// 注释", "cm-lp-tok-comment", COLOR.comment],
    ["const limit: number = 42", "const", "cm-lp-tok-keyword", COLOR.keyword],
    ["const limit: number = 42", "number", "cm-lp-tok-type", COLOR.type],
    [`return \`hello \${name}\``, "`hello ${", "cm-lp-tok-string", COLOR.string],
    ["def greet(name: str) -> str:", "def", "cm-lp-tok-keyword", COLOR.keyword],
    [`return f"hello {name}"`, '"hello ', "cm-lp-tok-string", COLOR.string],
    [`echo "hello" | wc -l`, '"hello"', "cm-lp-tok-string", COLOR.string],
    [`echo "hello" | wc -l`, "-l", "cm-lp-tok-property", COLOR.property],
    [`{"name": "lumir", "count": 3}`, "3", "cm-lp-tok-literal", COLOR.literal],
  ];
  for (const [line, text, cls, color] of cases) {
    const spans = await tokenSpans(page, line);
    const hit = spans.find((span) => span.text.includes(text) && span.cls.includes(cls));
    expect(hit, `${line} → ${text} 应为 ${cls}`).toBeDefined();
    expect(hit!.color, `${text} 的颜色`).toBe(color);
  }

  // json 键取属性色：legacy json mode 的键是 `string property` 复合 token，property
  // 经 parser 的 tokenTable（JSON_TOKEN_TABLE）解析成 tags.propertyName，键因此同时带
  // string 与 property 两个类；theme.ts 里 .cm-lp-tok-property 在 .cm-lp-tok-string 之后，
  // 靠后者命中。M147 前 property 无 tag 可用，键只剩 string、与值同色——本行旧口径
  //（「键取字符串色」）由此反转：preview 侧不再向 code 模式的**旧**行为对齐，而是两侧
  // 同时对齐到新的正确行为（parity 方向没变，锚点换了）。
  const jsonSpans = await tokenSpans(page, `{"name": "lumir"`);
  const jsonKey = jsonSpans.find((span) => span.text === '"name"');
  expect(jsonKey?.cls).toContain("cm-lp-tok-property");
  expect(jsonKey?.color).toBe(COLOR.property);
  const jsonValue = jsonSpans.find((span) => span.text === '"lumir"');
  expect(jsonValue?.cls).toBe("cm-lp-tok-string");
  expect(jsonValue?.color).toBe(COLOR.string);

  // 未知语言（`text`）与无 info 的围栏：不着色
  for (const line of ["fenced code -- source stays literal", "no info string stays plain"]) {
    expect(await tokenSpans(page, line), line).toEqual([]);
    const color = await page.locator(".cm-line", { hasText: line }).evaluate((el) => getComputedStyle(el).color);
    expect(color).toBe(COLOR.text);
  }

  // 全文所有 token 色必须来自既有 editorial token，不引入新色
  const used = await page.locator("span[class*='cm-lp-tok-']").evaluateAll((spans) =>
    [...new Set(spans.map((span) => getComputedStyle(span).color))],
  );
  expect(used.length).toBeGreaterThan(0);
  for (const color of used) expect(ALLOWED.has(color), color).toBe(true);

  await expectScreenshot(page, "render-codeblock.png");

  // 整页基线是 1200×800 的**视口**截图（playwright.config 未开 fullPage），json 行落在折叠线
  // 以下——本次修复前逐张核对过基线，那条键色从没进过任何整页基线，整页对比守不住它。
  // 这里补一张元素级基线（同 m133 的 overlay 元素截图口径）把键/值分色钉在视觉层。
  // 必须放在整页截图**之后**：元素截图会把该行滚进视口，先截会改掉整页基线的滚动位置。
  await expectScreenshot(page.locator(".cm-line", { hasText: `{"name": "lumir"` }).first(), "render-codeblock-json-line.png");
});

/** 把某行滚进视口：位置取自 CM6 的行块坐标（与字体 / 布局无关），不靠猜滚动量。 */
async function scrollToLine(page: Page, needle: string): Promise<void> {
  await page.evaluate((text) => {
    const view = (document.querySelector(".cm-content") as unknown as { cmTile: { root: { view: any } } }).cmTile.root.view;
    const doc: string = view.state.doc.toString();
    const at = doc.indexOf(text);
    if (at < 0) throw new Error(`文档里没有 ${text}`);
    view.scrollDOM.scrollTop = Math.max(0, view.lineBlockAt(view.state.doc.lineAt(at).from).top - 40);
  }, needle);
}

/** 某行上**真的上了色**的 token（原文 trim、计算色 ≠ 行自身色），按文档顺序。
 *  CM6 只为可见区域建装饰，故调用前须先 `scrollToLine`；再等目标 token 真出现才读。
 *  比色值不比类名：围栏侧是 `cm-lp-tok-*`、code 模式侧是 CM6 自动生成的 `ͼ*`。 */
async function coloredTokens(page: Page, lineNeedle: string, expectToken: string) {
  const line = page.locator(".cm-line", { hasText: lineNeedle }).first();
  await line.waitFor();
  const read = () =>
    line.evaluate((el) => {
      const base = getComputedStyle(el).color;
      return [...el.querySelectorAll<HTMLElement>("span")]
        .map((span) => ({ text: (span.textContent ?? "").trim(), color: getComputedStyle(span).color }))
        .filter((token) => token.text !== "" && token.color !== base);
    });
  await expect
    .poll(async () => (await read()).some((token) => token.text === expectToken), {
      message: `「${lineNeedle}」行上应出现已着色的 ${expectToken}`,
    })
    .toBe(true);
  return read();
}

test("DOM：同段 yaml 在围栏（yaml）与只读 .yml / .yaml 文件（code 模式）里配色逐条相同", async ({ page }) => {
  // code 模式侧的内容直接从 fixture 的 ```yaml 围栏里取——「同一段 yaml」由构造保证，
  // 两处各写一份会在下一次改 fixture 时静默漂移（REVIEW.md 「同一语义两处真源」条）。
  const yamlBlock = /```yaml\n([\s\S]*?)```/.exec(source)?.[1] ?? "";
  expect(yamlBlock, "fixture 里应有 ```yaml 围栏").toContain("key: north");
  await stubTauri(page, {
    entries: [
      { path: "languages.md", kind: "file", size: source.length, mtime_ms: 0 },
      { path: "config.yml", kind: "file", size: yamlBlock.length, mtime_ms: 0 },
      { path: "config.yaml", kind: "file", size: yamlBlock.length, mtime_ms: 0 },
    ],
    files: { "languages.md": source, "config.yml": yamlBlock, "config.yaml": yamlBlock },
  });
  await page.goto("/");
  await page.locator('.ft-row[title="languages.md"]').click();
  await expect(page.locator(".cm-lp-tok-keyword").first()).toBeVisible();

  // 围栏侧（md 渲染路径）：取一段同时含键与行尾注释的行——两个 token、两种色，比单 token 更有区分度
  await scrollToLine(page, "特殊维度");
  const fenceLine = await coloredTokens(page, "特殊维度", "name");
  expect(fenceLine).toEqual([
    { text: "name", color: COLOR.property },
    { text: "# 特殊维度：values 来自当月 _current.md", color: COLOR.comment },
  ]);
  await scrollToLine(page, "key: north");
  const fenceKeyLine = await coloredTokens(page, "key: north", "key");
  expect(fenceKeyLine).toEqual([{ text: "key", color: COLOR.property }]);

  // code 模式侧：同一段 yaml（逐字节相同）。非 md 的 code 会话自 editable-non-md-files
  // 起可编辑——本用例钉的是两侧配色逐条相同，可编辑性与之正交。
  for (const file of ["config.yml", "config.yaml"]) {
    await page.locator(`.ft-row[title="${file}"]`).click();
    await expect(page.locator(".cm-content"), file).toHaveAttribute("contenteditable", "true");
    await expect(page.locator(".cm-content"), file).toHaveAttribute("aria-readonly", "false");
    expect(await coloredTokens(page, "特殊维度", "name"), file).toEqual(fenceLine);
    expect(await coloredTokens(page, "key: north", "key"), file).toEqual(fenceKeyLine);
  }

  // 围栏侧 ```yml：别名走同一条 parser 路径，键同样取属性名色
  await page.locator('.ft-row[title="languages.md"]').click();
  await expect(page.locator(".cm-lp-tok-keyword").first()).toBeVisible();
  await scrollToLine(page, "key: category");
  expect(await coloredTokens(page, "key: category", "key")).toEqual([{ text: "key", color: COLOR.property }]);
});

test("DOM：同段 rust（含字符 / 字节字符字面量）在围栏与 code 模式里配色逐条相同", async ({ page }) => {
  // 与 yaml 那条同口径（同段文本两侧逐 token 同色），但 fence 文档与 .rs 文件内容都在
  // 本用例内构造——fixture（tests/visual/fixtures/render-codeblock/）不在本 mission 范围内，
  // 不为它扩 scope。
  const rustCode = ["// 注释", "fn main() {", "    let c = 'a';", "    let b = b'x';", '    let s = "str";', "}"].join("\n");
  const fenceDoc = `# rust parity\n\n\`\`\`rust\n${rustCode}\n\`\`\`\n`;
  await stubTauri(page, {
    entries: [
      { path: "parity-rust.md", kind: "file", size: fenceDoc.length, mtime_ms: 0 },
      { path: "main.rs", kind: "file", size: rustCode.length, mtime_ms: 0 },
    ],
    files: { "parity-rust.md": fenceDoc, "main.rs": rustCode },
  });
  await page.goto("/");
  await page.locator('.ft-row[title="parity-rust.md"]').click();
  await expect(page.locator(".cm-lp-tok-keyword").first()).toBeVisible();

  // 围栏侧：字符 / 字节字符字面量取字符串色——修前它们是正文色（tagsForStyle 把
  // "string special" 整条丢了），本断言即那条旧口径的反转
  await scrollToLine(page, "let c = 'a'");
  const fenceChar = await coloredTokens(page, "let c = 'a'", "'a'");
  expect(fenceChar).toEqual([
    { text: "let", color: COLOR.keyword },
    { text: "'a'", color: COLOR.string },
  ]);
  const fenceByte = await coloredTokens(page, "let b = b'x'", "b'x'");
  expect(fenceByte).toEqual([
    { text: "let", color: COLOR.keyword },
    { text: "b'x'", color: COLOR.string },
  ]);
  const fenceStr = await coloredTokens(page, 'let s = "str"', '"str"');
  expect(fenceStr).toEqual([
    { text: "let", color: COLOR.keyword },
    { text: '"str"', color: COLOR.string },
  ]);

  // code 模式侧：同一段 rust（逐字节相同）在 .rs 文件里取到逐条相同的配色
  await page.locator('.ft-row[title="main.rs"]').click();
  expect(await coloredTokens(page, "let c = 'a'", "'a'")).toEqual(fenceChar);
  expect(await coloredTokens(page, "let b = b'x'", "b'x'")).toEqual(fenceByte);
  expect(await coloredTokens(page, 'let s = "str"', '"str"')).toEqual(fenceStr);
});

test("DOM：围栏 toml / yaml 的取色（键属性色、toml 的 atom 不跟着变）", async ({ page }) => {
  await open(page);

  // 像素断言排在最前，顺序固定：先整页（滚到新增块所在位置）再元素级——元素截图会把目标行滚进
  // 视口，先截会改掉整页位置。放在计算色断言之前是为了让「视觉层」这一关独立可达：只改类名而不
  // 改色值这类回归计算色断言看不出来，只有基线比得出来（REVIEW.md「断言等价于子串 / 容差吞掉真实变化」条）。
  await scrollToLine(page, "[[hooks]]");
  // 整页这张**必须覆盖容差**（REVIEW.md 「容差吞掉真实变化」条）：实测把 yaml 的键色改回旧值（键回到字面量赭色），
  // 这张 1200×800 的差异是 **958 像素**，而全局 maxDiffPixelRatio 0.001 的额度是 **960 像素**——
  // 差 2 像素就静默假绿。0.0005（480 像素）留 2 倍余量，同时仍远大于本地渲染抖动（同一基线的
  // 正常 run 逐像素零差异）。元素级那张不受此问题影响（766×29，额度 22 像素、差异 92 像素）。
  await expectScreenshot(page, "render-codeblock-toml-yaml.png", { maxDiffPixelRatio: 0.0005 });
  await expectScreenshot(page.locator(".cm-line", { hasText: "event = 'PreToolUse'" }).first(), "render-codeblock-toml-line.png");
  await expectScreenshot(page.locator(".cm-line", { hasText: "特殊维度" }).first(), "render-codeblock-yaml-line.png");

  // yaml：键取属性色、注释取注释色。修前这一行的 span 是 `cm-lp-tok-literal` / `cm-lp-tok-comment`
  //（键与数字、布尔同色 = 整块只出一种颜色），本断言即那条旧口径的反转。
  await scrollToLine(page, "特殊维度");
  expect(await coloredTokens(page, "特殊维度", "name")).toEqual([
    { text: "name", color: COLOR.property },
    { text: "# 特殊维度：values 来自当月 _current.md", color: COLOR.comment },
  ]);

  // toml：表头 `[[hooks]]` 与布尔 `true` 取字面量色——`atom` 在 toml mode 有三处语义
  //（表头 / 布尔 / 日期），tokenTable 按 token 名映射、分不开，故本 change 明确不改 toml。
  await scrollToLine(page, "[[hooks]]");
  expect(await coloredTokens(page, "[[hooks]]", "[[hooks]]")).toEqual([{ text: "[[hooks]]", color: COLOR.literal }]);
  expect(await coloredTokens(page, "enabled = true", "enabled")).toEqual([
    { text: "enabled", color: COLOR.property },
    { text: "true", color: COLOR.literal },
  ]);
});

test("编辑态：块内输入即时着色，颜色不溢出到块外段落", async ({ page }) => {
  await open(page);

  // 代码块外段落：无 token 装饰、取正文色
  const outside = async () =>
    page.locator(".cm-line", { hasText: "着色不得溢出到代码块之外" }).evaluate((el) => ({
      tokens: el.querySelectorAll("span[class*='cm-lp-tok-']").length,
      color: getComputedStyle(el).color,
    }));
  expect(await outside()).toEqual({ tokens: 0, color: COLOR.text });

  // 光标进代码块（编辑态）行尾追加注释：新文本立即按注释色着色
  const line = page.locator(".cm-line", { hasText: "let total = 42" });
  await line.click();
  await page.keyboard.press("End");
  await page.keyboard.type(" // 追加注释");
  await expect.poll(async () => {
    const spans = await page.locator(".cm-line", { hasText: "追加注释" }).evaluate((el) =>
      [...el.querySelectorAll<HTMLElement>("span")].filter((span) => (span.textContent ?? "").includes("追加注释")).map((span) => [span.className, getComputedStyle(span).color]),
    );
    return spans.some(([cls, color]) => (cls as string).includes("cm-lp-tok-comment") && color === COLOR.comment);
  }).toBe(true);
  expect(await readDocument(page)).toContain("// 追加注释");

  // 输入后块外段落仍无着色（装饰按代码块边界裁剪）
  expect(await outside()).toEqual({ tokens: 0, color: COLOR.text });
});

// ---------------------------------------------------------------------------
// M180（change line-wrap-options）：折行口径——文件级默认折行、代码块默认不折行。
// 四条组合、「一元素一条规则」与「文字可达」在这层守（chromium 的 getComputedStyle + 滚动几何）；
// 真机侧另有一套（scripts/acceptance/scenarios/*wrap*），分工见那边的场景说明。
// 判定用**同一份文档里的短行**做单行基准，不写死行高：字体与行高来自排版基线变量，
// 写死 28px 这类数字会在下次改基线时静默失配（REVIEW.md「断言等价于子串 / 同一语义两处真源」条）。
// ---------------------------------------------------------------------------

const WRAP_SOURCE = readFileSync(new URL("../fixtures/render-codeblock/wrap.md", import.meta.url), "utf8");
const PROSE_NEEDLE = "超长正文行";
const PROSE_END = "PROSE-END-MARK";
const CODE_NEEDLE = "CODE-END-MARK";
const WRAP_MUTATION = process.env.LUMIR_RENDER_CODEBLOCK_WRAP_MUTATION;
/** [keys] 把两条默认不绑键的折行命令绑到默认表里的两个空位（⌃J / ⌃K）。本版界面上没有别的
 *  触发路径（不做 M-x，见 spec 的已知边界），绑键因此既是场景的入口，也是 spec 里
 *  「配置绑定后真的能触发」那条 scenario 的验证形态。 */
const WRAP_KEYS = { "Ctrl-j": "view.toggle-line-wrap", "Ctrl-k": "view.toggle-code-block-wrap" };

/** 装载折行 fixture（md 模式 + 两条命令已绑键），并等配置覆盖真的挂上分发器。
 *
 *  `editorConfig` 非空时在桩**之后**再包一层 `config_get`（见 patchEditorConfig）：
 *  `stubTauri` 的 config_get 只出 `editor.mode`，而「配置项真的被消费」这条接线
 *  （main.ts 的 `editor.setWrap`）需要能构造启动口径的四种取值。 */
async function openWrap(page: Page, editorConfig?: Record<string, unknown>): Promise<void> {
  await stubTauri(page, {
    entries: [{ path: "wrap.md", kind: "file", size: WRAP_SOURCE.length, mtime_ms: 0 }],
    files: { "wrap.md": WRAP_SOURCE },
    config: { keys: WRAP_KEYS },
  });
  if (editorConfig !== undefined) await patchEditorConfig(page, editorConfig);
  await page.goto("/");
  await page.locator('.ft-row[title="wrap.md"]').click();
  await expect(page.locator(".modeline-path")).toHaveText("wrap.md");
  await configApplied(page);
  await page.waitForTimeout(80);
}

/** 给桩的 `config_get` 应答补上 editor 表里的折行两项（启动口径的来源）。
 *
 *  为什么不改 `tests/visual/scenes/tauri-stub.ts`：它的 `config` 形状由套件里所有场景共用，
 *  为一个场景放宽形状会把别的场景一并拖进来；而 `addInitScript` 的注册顺序保证这里包到的
 *  一定是桩刚装好的那份 invoke（后注册的脚本后跑）。
 */
async function patchEditorConfig(page: Page, editor: Record<string, unknown>): Promise<void> {
  await page.addInitScript((extra) => {
    type Invoke = (cmd: string, args: unknown) => Promise<unknown>;
    const internals = (window as unknown as { __TAURI_INTERNALS__?: { invoke?: Invoke } }).__TAURI_INTERNALS__;
    if (internals?.invoke === undefined) throw new Error("patchEditorConfig 必须在 stubTauri 之后调用");
    const original = internals.invoke.bind(internals);
    internals.invoke = async (cmd, args) => {
      const result = await original(cmd, args);
      if (cmd !== "config_get" || result === null || typeof result !== "object") return result;
      const snapshot = result as { config?: { editor?: Record<string, unknown> } };
      if (snapshot.config === undefined) return result;
      return {
        ...(result as object),
        config: { ...snapshot.config, editor: { ...snapshot.config.editor, ...extra } },
      };
    };
  }, editor);
}

/** 某行的折行读数：计算 white-space / overflow-wrap + 行盒高度。 */
async function lineWrap(page: Page, needle: string) {
  return page.locator(".cm-line", { hasText: needle }).first().evaluate((el) => {
    const style = getComputedStyle(el);
    return { whiteSpace: style.whiteSpace, overflowWrap: style.overflowWrap, height: el.getBoundingClientRect().height };
  });
}

/** 某行的行盒高度（拿来做单行基准）。 */
async function rowHeight(page: Page, needle: string): Promise<number> {
  return page.locator(".cm-line", { hasText: needle }).first().evaluate((el) => el.getBoundingClientRect().height);
}

/** 视觉行数：行盒高度 ÷ 同一文档里短行的行盒高度。 */
function visualLines(height: number, unit: number): number {
  return Math.round(height / unit);
}

/** 折行 fixture 里含超长代码行那个容器的读数。 */
async function codeContainer(page: Page) {
  return page.locator(".cm-lp-codeblock-scroll", { hasText: CODE_NEEDLE }).first().evaluate((el) => {
    const style = getComputedStyle(el);
    return {
      scrollWidth: el.scrollWidth,
      clientWidth: el.clientWidth,
      overflowX: style.overflowX,
      background: style.backgroundColor,
      role: el.getAttribute("role"),
      label: el.getAttribute("aria-label"),
      tabindex: el.getAttribute("tabindex"),
    };
  });
}

/** Markdown nowrap 的自然长行由 contentDOM 承载；outer 与 doc chrome 只读，不跟随 inner 横滚。 */
async function readProseScrollport(page: Page, toEnd = false) {
  return page.evaluate(({ toEnd, mutation, proseNeedle, proseEnd }) => {
    const inner = document.querySelector<HTMLElement>(".cm-content.cm-lp-reading-scrollport");
    const outer = document.querySelector<HTMLElement>(".cm-scroller");
    const line = [...document.querySelectorAll<HTMLElement>(".cm-line")].find(el => el.textContent?.includes(proseNeedle));
    if (!inner || !outer || !line) throw new Error("nowrap 的 inner/outer/自然长行必须在场");
    const walker = document.createTreeWalker(line, NodeFilter.SHOW_TEXT);
    let textNode: Node | null = null;
    while (walker.nextNode()) {
      if (walker.currentNode.textContent?.includes(proseEnd)) {
        textNode = walker.currentNode;
        break;
      }
    }
    if (!textNode?.textContent) throw new Error("自然长行的末端文本节点必须在场");
    const range = document.createRange();
    const start = textNode.textContent.indexOf(proseEnd);
    range.setStart(textNode, start);
    range.setEnd(textNode, start + proseEnd.length);
    if (toEnd) inner.scrollLeft = inner.scrollWidth;
    const end = range.getBoundingClientRect();
    const innerBox = inner.getBoundingClientRect();
    const inlineInset = Number.parseFloat(getComputedStyle(inner).paddingLeft);
    const chrome = (selector: string) => {
      const el = document.querySelector<HTMLElement>(selector);
      if (!el) throw new Error(`doc chrome 必须在场：${selector}`);
      const box = el.getBoundingClientRect();
      return { left: box.left, right: box.right };
    };
    const title = chrome(".cm-lp-doc-title-outer");
    const endMarker = chrome(".cm-lp-end-marker");
    const result = {
      inner: {
        x: inner.scrollLeft,
        max: inner.scrollWidth - inner.clientWidth,
        scrollWidth: inner.scrollWidth,
        clientWidth: inner.clientWidth,
        left: innerBox.left,
        right: innerBox.right,
        textLeft: innerBox.left + inlineInset,
        textRight: innerBox.right - inlineInset,
      },
      outer: { x: outer.scrollLeft, max: outer.scrollWidth - outer.clientWidth },
      chrome: { titleLeft: title.left, titleRight: title.right, endLeft: endMarker.left, endRight: endMarker.right },
      end: { left: end.left, right: end.right },
    };
    if (mutation === "inner" && toEnd) result.inner.x = 0;
    if (mutation === "outer") result.outer.max = 1;
    if (mutation === "chrome" && toEnd) result.chrome.titleLeft += 2;
    if (mutation === "clip" && toEnd) result.end.right = result.inner.textRight + 2;
    return result;
  }, { toEnd, mutation: WRAP_MUTATION, proseNeedle: PROSE_NEEDLE, proseEnd: PROSE_END });
}

/** 把一个块级横滚容器滚到最右，并读「正文文本右端距容器右缘还有多远」。
 *  形参类型走 `ReturnType<Page["locator"]>`（= Playwright 的 Locator）：本文件只从
 *  `@playwright/test` 引了 Page 一个类型，为此再引一个类型名不值当。 */
async function scrollToEnd(el: ReturnType<Page["locator"]>) {
  return el.evaluate((node) => {
    const box = node as HTMLElement;
    box.scrollLeft = box.scrollWidth;
    const line = [...box.querySelectorAll<HTMLElement>(".cm-line")].find(
      (item) => (item.textContent ?? "").includes("CODE-END-MARK"),
    )!;
    const range = document.createRange();
    range.selectNodeContents(line);
    const edge = box.getBoundingClientRect();
    const probe = document.elementFromPoint(edge.right - 4, edge.top + 4);
    return {
      scrollLeft: box.scrollLeft,
      maxScroll: box.scrollWidth - box.clientWidth,
      textRight: range.getBoundingClientRect().right,
      edgeRight: edge.right,
      probeBackground: probe instanceof HTMLElement ? getComputedStyle(probe).backgroundColor : "",
      /** 右缘探针是否仍落在**本容器内**：M288 起底板是容器的负 z-index 伪元素，
       *  `elementFromPoint` 看不到伪元素（它给出的是容器或它的行，两者的 background 都是
       *  transparent）——「那一列不露白」因此改由「探针仍在块内 + 底板伪元素存在且不透明」
       *  联合判（见下方用例的注释）。 */
      probeInside: probe instanceof HTMLElement && box.contains(probe),
    };
  });
}

test("默认口径：代码块不折行（块内可滚、行尾可达）、正文行折行——一元素一条规则", async ({ page }) => {
  await openWrap(page);
  await scrollToLine(page, CODE_NEEDLE);

  // 代码块行：white-space 被内容级 class 压回 pre、overflow-wrap 回 normal
  //（只改 white-space 不够——overflow-wrap 是继承属性，不压回 normal 长行仍会被切碎）
  const code = await lineWrap(page, CODE_NEEDLE);
  expect(code.whiteSpace).toBe("pre");
  expect(code.overflowWrap).toBe("normal");
  // 正文行：仍继承 .cm-content 的 break-spaces——代码块那一层不改它
  const prose = await lineWrap(page, PROSE_NEEDLE);
  expect(prose.whiteSpace).toBe("break-spaces");

  // 视觉行数：代码块恰好一行、正文折成多行
  expect(visualLines(code.height, await rowHeight(page, "short code line")), "超长代码行不得折出第二行").toBe(1);
  expect(visualLines(prose.height, await rowHeight(page, "正文段落")), "超长正文行应在栏内折行").toBeGreaterThan(2);

  // 容器：存在、可聚焦、带读屏名、横滚（不是裁切）
  const box = await codeContainer(page);
  expect(box.role).toBe("region");
  expect(box.label).toBe("Markdown 代码块 1");
  expect(box.tabindex).toBe("0");
  expect(box.overflowX).toBe("auto");
  expect(box.scrollWidth, "超长代码行必须在容器内溢出（否则本场景没有区分度）").toBeGreaterThan(box.clientWidth);

  // 文字可达底线（spec：「MUST NOT 出现文字被裁掉且无法到达」）：滚到最右后行尾进可视区
  const end = await scrollToEnd(page.locator(".cm-lp-codeblock-scroll", { hasText: CODE_NEEDLE }).first());
  expect(end.scrollLeft).toBeGreaterThan(0);
  expect(end.scrollLeft).toBe(end.maxScroll);
  expect(end.textRight - end.edgeRight, "行尾必须能滚进可视区").toBeLessThanOrEqual(1);
  // 元素级基线钉住「滚到最右」的现场（行尾可见 + 容器底板铺满）。整页基线不在这里重复拍：
  // 「四种组合」那组按口径各拍一张，其中默认口径那张与这里的整页状态逐字节相同——
  // 同一状态两张基线是空占（REVIEW.md 「断言等价于子串」条「看着有覆盖、其实不判任何东西」的同族形态）。
  await expectScreenshot(
    page.locator(".cm-lp-codeblock-scroll", { hasText: CODE_NEEDLE }).first(),
    "wrap-codeblock-scrolled-to-end.png",
  );
});

test("代码块容器键盘可达：focus() 持焦 → → 120px → End 最右 → Home 最左 → Escape 交还焦点", async ({ page }) => {
  await openWrap(page);
  await scrollToLine(page, CODE_NEEDLE);
  const container = page.locator(".cm-lp-codeblock-scroll", { hasText: CODE_NEEDLE }).first();
  // 用 focus() 而非 click()：点击走 CM 的 mousedown 会把焦点收回 contentDOM，而「容器自身
  // 持有焦点」正是 when 条件的判据（与 m131-keymap-behavior 的表格场景同款口径）。
  await container.evaluate((el) => (el as HTMLElement).focus());
  expect(await page.evaluate(() => document.activeElement?.className ?? "")).toContain("cm-lp-codeblock-scroll");

  await page.keyboard.press("ArrowRight");
  await page.waitForTimeout(60);
  expect(await container.evaluate((el) => el.scrollLeft), "→ 步进 120px（与表格容器同一口径）").toBe(120);
  await page.keyboard.press("End");
  await page.waitForTimeout(60);
  expect(await container.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeGreaterThan(120);
  expect(await container.evaluate((el) => el.scrollLeft), "End 滚到最右").toBe(
    await container.evaluate((el) => el.scrollWidth - el.clientWidth),
  );
  await page.keyboard.press("Home");
  await page.waitForTimeout(60);
  expect(await container.evaluate((el) => el.scrollLeft), "Home 回到最左").toBe(0);
  await page.keyboard.press("Escape");
  await page.waitForTimeout(60);
  expect(
    await page.evaluate(() => document.querySelector(".cm-content")?.contains(document.activeElement) ?? false),
    "Escape 把焦点交还编辑器",
  ).toBe(true);
  // 全程文档逐字节不变（只读操作不得改文档）
  expect(await readDocument(page)).toBe(WRAP_SOURCE);
});

test("光标落在代码块文本里时方向键仍归 caret（容器没持有焦点就不接管）", async ({ page }) => {
  await openWrap(page);
  await scrollToLine(page, CODE_NEEDLE);
  // 点进代码块文本：焦点回到编辑器内容区，容器不是活动元素
  await page.locator(".cm-line", { hasText: CODE_NEEDLE }).first().click();
  await page.waitForTimeout(60);
  expect(
    await page.evaluate(() => document.activeElement?.className ?? ""),
    "点击后活动元素应是编辑器内容区，不是容器（否则本场景验不到收紧后的判据）",
  ).toContain("cm-content");
  const before = await page.evaluate(() => {
    const view = (document.querySelector(".cm-content") as unknown as { cmTile: { root: { view: any } } }).cmTile.root.view;
    return view.state.selection.main.head;
  });
  await page.keyboard.press("ArrowRight");
  await page.waitForTimeout(60);
  const after = await page.evaluate(() => {
    const view = (document.querySelector(".cm-content") as unknown as { cmTile: { root: { view: any } } }).cmTile.root.view;
    return view.state.selection.main.head;
  });
  expect(after, "⌃ 光标应右移一个字符").toBeGreaterThan(before);
  expect(await page.locator(".cm-lp-codeblock-scroll", { hasText: CODE_NEEDLE }).first().evaluate((el) => el.scrollLeft)).toBe(0);
});

test("四种组合逐格可判：两个轴正交，代码块折行时不装容器", async ({ page }) => {
  await openWrap(page);
  await scrollToLine(page, CODE_NEEDLE);
  const codeUnit = await rowHeight(page, "short code line");
  const proseUnit = await rowHeight(page, "正文段落");

  /** 当前状态的读数：两行的 white-space、容器个数、两行的视觉行数。 */
  const read = async () => {
    const code = await lineWrap(page, CODE_NEEDLE);
    const prose = await lineWrap(page, PROSE_NEEDLE);
    return {
      codeWhiteSpace: code.whiteSpace,
      proseWhiteSpace: prose.whiteSpace,
      containers: await page.locator(".cm-lp-codeblock-scroll").count(),
      codeLines: visualLines(code.height, codeUnit),
      proseLines: visualLines(prose.height, proseUnit),
    };
  };
  const toggle = async (key: string) => {
    await page.keyboard.press(key);
    await page.waitForTimeout(80);
  };

  // ① 配置缺省：文件折行 + 代码块不折行（两处代码块各一个容器）
  let now = await read();
  expect(now).toMatchObject({ codeWhiteSpace: "pre", proseWhiteSpace: "break-spaces" });
  expect(now.containers, "代码块不折行时应有横滚容器").toBeGreaterThan(0);
  expect(now.codeLines).toBe(1);
  expect(now.proseLines).toBeGreaterThan(1);
  await expectScreenshot(page, "wrap-combo-1-file-fold-block-nowrap.png");

  // ② 关掉文件级折行：正文行压回 pre、代码块口径不变（一元素一条规则），编辑区可横向到达
  await toggle("Control+j");
  now = await read();
  expect(now).toMatchObject({ codeWhiteSpace: "pre", proseWhiteSpace: "pre" });
  expect(now.containers, "文件级折行开关不改代码块那一条规则").toBeGreaterThan(0);
  expect(now.proseLines, "关掉文件级折行后超长正文行必须是一行").toBe(1);
  const beforeScroll = await readProseScrollport(page);
  expect(beforeScroll.inner.max, "自然长行必须在 contentDOM inner 产生横滚").toBeGreaterThan(0);
  expect(beforeScroll.inner.x).toBe(0);
  expect(beforeScroll.outer, "自然长行不得再撑大或移动 outer").toEqual({ x: 0, max: 0 });
  const afterScroll = await readProseScrollport(page, true);
  expect(afterScroll.inner.scrollWidth, "超长正文行必须让 inner 可横向滚动（不是裁切）").toBeGreaterThan(afterScroll.inner.clientWidth);
  expect(afterScroll.inner.x, "inner 必须能滚到真实最右").toBe(afterScroll.inner.max);
  expect(afterScroll.inner.x).toBeGreaterThan(0);
  expect(afterScroll.outer, "inner 横滚不得泄漏成 outer 溢出或位移").toEqual({ x: 0, max: 0 });
  expect(afterScroll.chrome, "inner 横滚不得移动 doc-title / END chrome").toEqual(beforeScroll.chrome);
  expect(afterScroll.end.left, "正文行尾左缘必须进入 X−44 的文字窗口").toBeGreaterThanOrEqual(afterScroll.inner.textLeft - 0.51);
  expect(afterScroll.end.right, "正文行尾右缘必须进入 X−44 的文字窗口，不能只裁掉").toBeLessThanOrEqual(afterScroll.inner.textRight + 0.51);
  await page.locator(".cm-content.cm-lp-reading-scrollport").evaluate(el => { el.scrollLeft = 0; });
  await page.waitForTimeout(60);
  await expectScreenshot(page, "wrap-combo-2-file-nowrap-block-nowrap.png");

  // ③ 打开代码块折行（文件级仍不折）：代码块变折行、横滚容器卸掉
  await toggle("Control+k");
  now = await read();
  expect(now).toMatchObject({ codeWhiteSpace: "break-spaces", proseWhiteSpace: "pre", containers: 0 });
  expect(now.codeLines, "代码块折行后超长代码行应折出多行").toBeGreaterThan(1);
  await expectScreenshot(page, "wrap-combo-3-file-nowrap-block-wrap.png");

  // ④ 文件级也折回来：两轴都折
  await toggle("Control+j");
  now = await read();
  expect(now).toMatchObject({ codeWhiteSpace: "break-spaces", proseWhiteSpace: "break-spaces", containers: 0 });
  expect(now.proseLines).toBeGreaterThan(1);
  await expectScreenshot(page, "wrap-combo-4-both-wrap.png");
});

// ---------------------------------------------------------------------------
// M477（Alex 2026-10-13 裁决）：块盒回到正文测度 + 块内左侧留白一档。
//
// 现场：M474 把内缩做成 `.cm-lp-codeblock-slot { margin-inline: var(--sp-7) }`——留白落在块的
// **外边距**上，整个块盒右移一档。Alex 判该方向不对：「不符预期。我之前反馈的是 code block
// **里面** 代码贴着 block 左边缘、而没有隔一点空间，导致视觉上局促。但我看了基线，发现现在
// 整个 code block 也往右缩进了，这不符合预期。」M477 撤回那条 margin，留白改由块内内边距承担
// （横滚档 = 容器自己的行内 padding，折行档 = slot 的 `padding-inline`，同一份 `--sp-7`）。
//
// 合同先行（docs/process/rendering-defect-contract-first.md）：把裁决后的几何钉成两条不变量，
// 而不是只对着一张 after 截图说「看着对」——
//   ① 块盒不内缩：`.cm-lp-codeblock-slot` 的左缘 == 正文测度左缘、右缘 == 测度右缘；
//   ② 块内左侧留白：代码行文字左缘 − 块背景左缘 == `--sp-7`（横滚 / 折行两档同口径）。
// 引用块内的嵌套代码块（change fix-container-block-geometry-dec09 起）：块随容器平移——① 的基准
// 换成该引用的内容左缘（引用段落首字符 x），右缘仍是测度右缘（可用宽度随容器内距收窄）；块内
// 的行不再自带竖线与内距，② 与顶层同口径（== --sp-7）。此前嵌套块停在测度左缘、行自带 2px 竖线
// + 14px 内边距（② 实测 30），本条曾只守「两档同口径」的下界。
// ---------------------------------------------------------------------------

/** 折行 fixture + 指定主题 / 折行档（M477 的几何用例要四态：两档 × light / eink）。
 *  与 `openWrap` 的分工：那条走 `patchEditorConfig` 测「配置项真的被消费」的启动接线；
 *  本条只需要桩的 config 通道把两档摆出来，主题也从同一通道给（**不**手贴 `data-theme`——
 *  那样只证明 CSS 有第三套取值，验不到主题施加那条接线）。 */
async function openWrapMode(page: Page, theme: "light" | "eink", blockWrap: boolean): Promise<void> {
  await stubTauri(page, {
    entries: [{ path: "wrap.md", kind: "file", size: WRAP_SOURCE.length, mtime_ms: 0 }],
    files: { "wrap.md": WRAP_SOURCE },
    config: { keys: WRAP_KEYS, theme, code_block_wrap: blockWrap },
  });
  await page.goto("/");
  await expect.poll(() => page.evaluate(() => document.documentElement.dataset.theme)).toBe(theme);
  await page.locator('.ft-row[title="wrap.md"]').click();
  await expect(page.locator(".modeline-path")).toHaveText("wrap.md");
  // 正观测：三个代码块（两处围栏 + 引用块内嵌套那处）都已被装饰层发现——`codeBlocksIn` 是
  // 视口有界的，装饰没到位时下面的读数会落到别的元素上，先把它挡掉（REVIEW.md 「读不到当成空」条）。
  await expect(page.locator(".cm-lp-codeblock-slot")).toHaveCount(3);
}

/** 一份代码块的几何读数（页面坐标）。四处坐标的定义与来源：
 *  · 正文测度 = `.cm-content` 的内容盒（`src/editor.ts` 的 baseTheme：中列是
 *    `--layout-doc-measure`、`paddingInline: var(--sp-13)`，而 `.cm-line` 的 padding 为 0）
 *    —— 块外正文文字实测就落在这条线上，故下面拿块外正文行当正观测；
 *  · 块盒 = `.cm-lp-codeblock-slot` 的 border box（两种折行档都在场的定位层）；
 *  · 块背景左缘 = **画底那一层**的 padding 盒左缘：横滚档是容器的 `::before`（`inset: 0`、
 *    包含块取 slot 的 padding 盒，容器盒与 slot 盒重合），折行档是 slot 自己的 `::before`。
 *    取 padding 盒（border box 左缘 + 该元素自己的 border-left）是为了让 eink 的 1px 黑框
 *    在两种档位下同样不算进内缩——框不是留白；
 *  · 代码行文字左缘 = 行内文本 Range 的左缘。MUST NOT 直接用 `.cm-line` 的行盒：引用块里的行
 *    带 2px 竖线 + 14px 内边距，行盒与文字不同位（那正是嵌套块读数更大的原因）。 */
async function blockGeometry(page: Page, needle: string) {
  return page.evaluate((text) => {
    const content = document.querySelector<HTMLElement>(".cm-content")!;
    const contentStyle = getComputedStyle(content);
    const contentRect = content.getBoundingClientRect();
    const measureLeft = contentRect.left + parseFloat(contentStyle.paddingLeft);
    const measureRight = contentRect.right - parseFloat(contentStyle.paddingRight);
    const prose = [...document.querySelectorAll<HTMLElement>(".cm-line")].find((el) =>
      (el.textContent ?? "").includes("正文段落"),
    );
    // 嵌套语境的容器内容左缘：引用段落行的首字符 x（与 quote-list-geometry 的 N1 / B1 同一参照）。
    const quote = [...document.querySelectorAll<HTMLElement>(".cm-line")].find((el) =>
      (el.textContent ?? "").includes("嵌套语境"),
    );
    let quoteLeft: number | null = null;
    if (quote) {
      const qr = document.createRange();
      const node = quote.lastChild?.nodeType === Node.TEXT_NODE ? quote.lastChild : quote;
      qr.selectNodeContents(node);
      const rects = [...qr.getClientRects()].filter((r) => r.width > 0);
      quoteLeft = rects.length ? Math.min(...rects.map((r) => r.left)) : null;
    }
    const slot = [...document.querySelectorAll<HTMLElement>(".cm-lp-codeblock-slot")].find((el) =>
      (el.textContent ?? "").includes(text),
    );
    if (!slot) throw new Error(`找不到含「${text}」的代码块（装饰未到位或 fixture 变了）`);
    const line = [...slot.querySelectorAll<HTMLElement>(".cm-line")].find((el) =>
      (el.textContent ?? "").includes(text),
    );
    if (!line) throw new Error(`含「${text}」的代码块里找不到那一行`);
    const slotRect = slot.getBoundingClientRect();
    const slotStyle = getComputedStyle(slot);
    const container = slot.querySelector<HTMLElement>(".cm-lp-codeblock-scroll");
    const containerRect = container?.getBoundingClientRect() ?? null;
    const containerStyle = container ? getComputedStyle(container) : null;
    const range = document.createRange();
    range.selectNodeContents(line);
    const textLeft = range.getBoundingClientRect().left;
    // 画底那一层（横滚档是容器、折行档是 slot）的 padding 盒左缘，见函数头。
    const paint = container ?? slot;
    const paintStyle = container ? containerStyle! : slotStyle;
    const paintLeft = paint.getBoundingClientRect().left + parseFloat(paintStyle.borderLeftWidth);
    return {
      measureLeft,
      measureRight,
      proseLeft: prose ? prose.getBoundingClientRect().left : null,
      quoteLeft,
      slotLeft: slotRect.left,
      slotRight: slotRect.right,
      slotBorderLeft: parseFloat(slotStyle.borderLeftWidth),
      containerLeft: containerRect?.left ?? null,
      containerRight: containerRect?.right ?? null,
      containerBorderLeft: containerStyle ? parseFloat(containerStyle.borderLeftWidth) : null,
      paintLeft,
      textLeft,
      inset: textLeft - paintLeft,
      sp7: parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--sp-7")),
    };
  }, needle);
}

/** 一组断言（① + ② + 容器盒），返回读数供跨档比对。`nested` 为真时只守 ② 的「同口径」半边。 */
async function expectBlockGeometry(
  page: Page,
  needle: string,
  label: string,
  options: { nested?: boolean; blockWrap?: boolean } = {},
) {
  const g = await blockGeometry(page, needle);
  // 容差一律 0.5px（toBeCloseTo 的 precision 0）：判据要抓的是「差一档 `--sp-7` = 14px」，
  // 0.5 的余量足够吸收亚像素抖动而不放进任何真实偏移。
  // 正观测：块外正文行确实落在测度左缘（否则下面的测度基准是空的，REVIEW.md 「读不到当成空」条）。
  expect(g.proseLeft, `${label}·正观测：块外正文行必须落在正文测度左缘`).toBeCloseTo(g.measureLeft, 0);
  // ① 块盒不内缩（M474 的形态是这里差一档 `--sp-7`）；嵌套块的左缘基准是引用的内容左缘。
  if (options.nested) {
    expect(g.quoteLeft, `${label}·正观测：读到引用段落首字符`).not.toBeNull();
    expect(g.slotLeft, `${label}·① 嵌套块盒左缘 == 引用内容左缘（随容器平移）`).toBeCloseTo(g.quoteLeft!, 0);
  } else {
    expect(g.slotLeft, `${label}·① 块盒左缘 == 正文测度左缘（不得内缩）`).toBeCloseTo(g.measureLeft, 0);
  }
  expect(g.slotRight, `${label}·① 块盒右缘 == 正文测度右缘`).toBeCloseTo(g.measureRight, 0);
  // ② 块内左侧留白：顶层与嵌套同口径。
  expect(
    Math.abs(g.inset - g.sp7),
    `${label}·② 代码文字左缘 − 块背景左缘 == --sp-7（实测差 ${g.inset}、token ${g.sp7}）`,
  ).toBeLessThanOrEqual(0.5);
  // 容器盒 = slot 盒（M477 的折行档内边距 MUST NOT 漏进横滚档；eink 的 1px 黑框挂容器）。
  if (options.blockWrap === true) {
    expect(g.containerLeft, `${label}·折行档 MUST NOT 装横滚容器`).toBeNull();
  } else if (options.blockWrap === false) {
    expect(g.containerLeft, `${label}·横滚档 MUST 装容器`).not.toBeNull();
    expect(g.containerLeft, `${label}·容器盒左缘 == slot 盒左缘`).toBeCloseTo(g.slotLeft, 1);
    expect(g.containerRight, `${label}·容器盒右缘 == slot 盒右缘`).toBeCloseTo(g.slotRight, 1);
  }
  return g;
}

test("几何：块盒与正文测度对齐、块内左侧留白一档（横滚 / 折行 × light / eink）", async ({ page }) => {
  const MODES = [
    { theme: "light", blockWrap: false, label: "light·横滚档" },
    { theme: "light", blockWrap: true, label: "light·折行档" },
    { theme: "eink", blockWrap: false, label: "eink·横滚档" },
    { theme: "eink", blockWrap: true, label: "eink·折行档" },
  ] as const;

  const insets: Record<string, { top: number; nested: number }> = {};
  const frames: Record<string, number> = {};
  for (const mode of MODES) {
    await openWrapMode(page, mode.theme, mode.blockWrap);
    const top = await expectBlockGeometry(page, CODE_NEEDLE, mode.label, { blockWrap: mode.blockWrap });
    const nested = await expectBlockGeometry(page, "NESTED-END-MARK", mode.label, {
      nested: true,
      blockWrap: mode.blockWrap,
    });
    insets[mode.label] = { top: top.inset, nested: nested.inset };
    // eink 规则⑤ 的黑框：横滚档挂在容器上、折行档挂在 slot 上（M295），都在 slot 盒上
    // ——本 mission 只加内边距，框 / 底板 / 行区带的关系一字不动，这里就把「框还在」钉一下；
    // 框色与底板 / 行区带的取值归 restyle-eink.spec.ts 的规则⑤ 用例（不在这里抄第二份，
    // REVIEW.md 「同一语义两处真源」条）。
    frames[mode.label] = mode.blockWrap ? top.slotBorderLeft : top.containerBorderLeft!;
    // 折行档的两处读数都属于同一个 slot，故只查顶层块那条即可代表本行。
  }
  for (const mode of MODES) {
    expect(frames[mode.label], `${mode.label}·eink 规则⑤：1px 黑框（本就挂在 slot 盒上）`).toBe(
      mode.theme === "eink" ? 1 : 0,
    );
  }

  // 「折行档与横滚档同一口径」：同一主题下两档的留白读数必须相同（顶层块 = token、
  // 嵌套块 = token + 引用行的 2px 竖线 + 14px 内边距）。这条是本 mission 的另一半判据——
  // 只写「折行档有一个留白」会让两档各缩一个不同的量也能过。
  for (const theme of ["light", "eink"] as const) {
    const roll = insets[`${theme}·横滚档`];
    const wrap = insets[`${theme}·折行档`];
    expect(
      Math.abs(wrap.top - roll.top),
      `${theme}：折行档与横滚档的块内左侧留白必须同口径（折行 ${wrap.top} / 横滚 ${roll.top}）`,
    ).toBeLessThanOrEqual(0.5);
    expect(
      Math.abs(wrap.nested - roll.nested),
      `${theme}：嵌套块的折行 / 横滚两档同样同口径（折行 ${wrap.nested} / 横滚 ${roll.nested}）`,
    ).toBeLessThanOrEqual(0.5);
  }
});

test("容器不改变纵向节奏；滚到右端不露白底（底板取自 --bg-2）", async ({ page }) => {
  // 两个 fixture 一起挂：纵向节奏要用**代码行都短于栏宽**的文档比（长行在折行打开时必然变高，
  // 那是折行本身的变化，不是容器的副作用）；底板要用真的会溢出的长行才能滚起来。
  await stubTauri(page, {
    entries: [
      { path: "languages.md", kind: "file", size: source.length, mtime_ms: 0 },
      { path: "wrap.md", kind: "file", size: WRAP_SOURCE.length, mtime_ms: 0 },
    ],
    files: { "languages.md": source, "wrap.md": WRAP_SOURCE },
    config: { keys: WRAP_KEYS },
  });
  await page.goto("/");
  await configApplied(page);
  await page.locator('.ft-row[title="languages.md"]').click();
  await expect(page.locator(".cm-lp-tok-keyword").first()).toBeVisible();
  await page.waitForTimeout(80);

  /** 某行行盒顶端的页面坐标（比容器装卸前后的纵向位置）。 */
  const topOf = async (needle: string) =>
    page.locator(".cm-line", { hasText: needle }).first().evaluate((el) => el.getBoundingClientRect().top);

  await scrollToLine(page, "[[hooks]]");
  const before = await topOf("[[hooks]]");
  await page.keyboard.press("Control+k");
  await page.waitForTimeout(80);
  expect(await page.locator(".cm-lp-codeblock-scroll").count(), "代码块折行时容器应卸掉").toBe(0);
  expect(Math.abs((await topOf("[[hooks]]")) - before), "卸掉容器不得挪动其下方内容").toBeLessThanOrEqual(0.5);
  await page.keyboard.press("Control+k");
  await page.waitForTimeout(80);
  expect(await page.locator(".cm-lp-codeblock-scroll").count(), "折回不折行时容器应装回").toBeGreaterThan(0);
  expect(Math.abs((await topOf("[[hooks]]")) - before), "装回容器同样不得挪动其下方内容").toBeLessThanOrEqual(0.5);

  // 底板：滚到最右后，容器右缘那一列必须有底色（滚出去的行盒不再覆盖那里）。
  // M288 起底板搬到了容器的负 z-index 伪元素上（`.cm-lp-codeblock-scroll::before/::after`）：
  // 容器自己的 `background` 是 in-flow 块的背景，会整块盖住 drawSelection 画在负 z-index 层
  // 上的选区（M288 的缺陷），因此它 MUST NOT 再落在容器身上。随之有两处口径变化：
  //   · 「底板是什么色 / 在不在」改读伪元素——`elementFromPoint` 看不到伪元素；
  //   · 「右缘那一列不露白」由「探针仍落在块内」+「底板伪元素存在且不透明、`inset: 0` 铺满
  //     容器盒」+「容器不定位（伪元素的包含块是横滚容器之外的 slot，底板不随内容滚动）」
  //     联合给出；**渲染结果**另有 `wrap-codeblock-scrolled-to-end.png` 这张整页基线钉着
  //     （滚到最右的现场，基线零 diff 即渲染未变）。
  await page.locator('.ft-row[title="wrap.md"]').click();
  await expect(page.locator(".modeline-path")).toHaveText("wrap.md");
  await scrollToLine(page, CODE_NEEDLE);
  const box = await codeContainer(page);
  const underlay = await page.locator(".cm-lp-codeblock-scroll", { hasText: CODE_NEEDLE }).first().evaluate((el) => ({
    base: getComputedStyle(el, "::before").backgroundColor,
    band: getComputedStyle(el, "::after").backgroundColor,
    position: getComputedStyle(el).position,
  }));
  const end = await scrollToEnd(page.locator(".cm-lp-codeblock-scroll", { hasText: CODE_NEEDLE }).first());
  expect(end.scrollLeft, "底板断言只有在真的滚起来之后才有意义").toBeGreaterThan(0);
  expect(underlay.base, "容器底板（负 z-index 伪元素）不得透明").not.toBe("rgba(0, 0, 0, 0)");
  expect(underlay.base, "底板与行区带同色（同一个 --code-bg）").toBe(underlay.band);
  expect(underlay.position, "容器 MUST NOT 定位：底板伪元素的包含块要落在横滚容器之外的 slot 上").toBe("static");
  expect(end.probeInside, "容器右缘那一列必须仍落在代码块内（不得是块外的空白）").toBe(true);
  expect(box.background, "容器自身不再带底色（M288：它会让位给负 z-index 底板）").toBe("rgba(0, 0, 0, 0)");
});

test("启动口径来自配置：line_wrap=false 正文不折、code_block_wrap=true 不装容器", async ({ page }) => {
  // 这一条守的是「配置项真的被消费」那条接线——全仓唯一的 config_get 消费点是 main.ts 的
  // editor.setWrap；桩外层补上 editor 的两项，等价于用户在 config.json 里写死它们。
  await openWrap(page, { line_wrap: false, code_block_wrap: false });
  await scrollToLine(page, CODE_NEEDLE);
  const folded = await lineWrap(page, PROSE_NEEDLE);
  expect(folded.whiteSpace, "配置 line_wrap=false 时正文行不折行").toBe("pre");
  expect(visualLines(folded.height, await rowHeight(page, "正文段落")), "正文行应恰好一行").toBe(1);
  // 文件级开关不改代码块那一条规则：仍不折行、容器仍在
  expect((await lineWrap(page, CODE_NEEDLE)).whiteSpace).toBe("pre");
  expect(await page.locator(".cm-lp-codeblock-scroll", { hasText: CODE_NEEDLE }).count()).toBe(1);

  // 反过来：配置 code_block_wrap=true 时代码块折行、容器不装（文件级仍是默认折行）
  await openWrap(page, { line_wrap: true, code_block_wrap: true });
  await scrollToLine(page, CODE_NEEDLE);
  const wrapped = await lineWrap(page, CODE_NEEDLE);
  expect(wrapped.whiteSpace, "配置 code_block_wrap=true 时代码块折行").toBe("break-spaces");
  expect(visualLines(wrapped.height, await rowHeight(page, "short code line"))).toBeGreaterThan(1);
  expect(await page.locator(".cm-lp-codeblock-scroll").count(), "折行打开时 MUST NOT 装横滚容器").toBe(0);
  expect((await lineWrap(page, PROSE_NEEDLE)).whiteSpace, "文件级口径不受代码块开关影响").toBe("break-spaces");
});

test("嵌套语境：引用块内的围栏代码块同样承载局部容器，不退化成整窗横滚", async ({ page }) => {
  await openWrap(page);
  await scrollToLine(page, "NESTED-END-MARK");
  const nested = page.locator(".cm-lp-codeblock-scroll", { hasText: "NESTED-END-MARK" });
  await expect(nested, "引用块内的围栏代码块也应有自己的横滚容器").toHaveCount(1);
  const box = await nested.evaluate((el) => ({
    scrollWidth: el.scrollWidth,
    clientWidth: el.clientWidth,
    lines: [...el.querySelectorAll<HTMLElement>(".cm-line")].map((line) => line.className).join("|"),
  }));
  expect(box.lines, "容器里应是引用块的那几行（说明局部容器真的落在嵌套语境里）").toContain("cm-lp-quote-line");
  expect(box.scrollWidth, "超长嵌套代码行应在容器内溢出").toBeGreaterThan(box.clientWidth);

  // 「局部容器」的判据：溢出被容器吃掉，编辑区不出现整窗横滚（design 明确否决的形态）。
  // 本 fixture 里唯一可能撑宽编辑区的东西就是这两处超长代码行（正文行折行），故等式成立即可判。
  const scroller = await page.evaluate(() => {
    const el = document.querySelector<HTMLElement>(".cm-scroller")!;
    return { scrollWidth: el.scrollWidth, clientWidth: el.clientWidth };
  });
  expect(scroller.scrollWidth, "嵌套代码块的溢出 MUST NOT 变成整窗横滚").toBe(scroller.clientWidth);

  // 文字可达：滚到右端后行尾进可视区
  const end = await nested.evaluate((el) => {
    el.scrollLeft = el.scrollWidth;
    const line = [...el.querySelectorAll<HTMLElement>(".cm-line")].find((item) =>
      (item.textContent ?? "").includes("NESTED-END-MARK"),
    )!;
    const range = document.createRange();
    range.selectNodeContents(line);
    return { scrollLeft: el.scrollLeft, gap: range.getBoundingClientRect().right - el.getBoundingClientRect().right };
  });
  expect(end.scrollLeft).toBeGreaterThan(0);
  expect(end.gap, "嵌套容器的行尾同样必须能滚进可视区").toBeLessThanOrEqual(1);
});

test("应用级口径（D1）：翻转作用于全部会话，新标签页取当前应用态", async ({ page }) => {
  // 这是本 change 与提案初稿的关键差异所在（D1 把标签页级改成应用级），因此必须有断言面：
  // 单一会话上的翻转只是「值变了」，应用级还要求**全部会话一致 + 新会话取当前值**。
  await stubTauri(page, {
    entries: [
      { path: "wrap.md", kind: "file", size: WRAP_SOURCE.length, mtime_ms: 0 },
      { path: "wrap2.md", kind: "file", size: WRAP_SOURCE.length, mtime_ms: 0 },
    ],
    files: { "wrap.md": WRAP_SOURCE, "wrap2.md": WRAP_SOURCE },
    config: { keys: WRAP_KEYS },
  });
  await page.goto("/");
  await page.locator('.ft-row[title="wrap.md"]').click();
  await expect(page.locator(".modeline-path")).toHaveText("wrap.md");
  await configApplied(page);
  await page.waitForTimeout(80);

  /** 当前标签里代码块行的口径（每次切完标签重新取）。 */
  const codeWhiteSpace = async () => (await lineWrap(page, CODE_NEEDLE)).whiteSpace;

  await scrollToLine(page, CODE_NEEDLE);
  expect(await codeWhiteSpace(), "起始是配置缺省口径").toBe("pre");

  // 在标签 A 上翻转代码块口径
  await page.keyboard.press("Control+k");
  await page.waitForTimeout(80);
  expect(await codeWhiteSpace()).toBe("break-spaces");

  // 让 A 先键入一下（M254 起单击本来就开正式标签；这里仍保留键入，避免断言依赖「没编辑过的标签
  // 会不会被顶掉」这类已退场的语义）
  await page.locator(".cm-content").click();
  await page.evaluate(() => {
    const view = (document.querySelector(".cm-content") as unknown as { cmTile: { root: { view: any } } }).cmTile.root.view;
    view.dispatch({ selection: { anchor: 0 } });
  });
  await page.keyboard.type("x");
  await expect(page.locator(".tab")).toHaveCount(1);
  // ⌘-点击新开标签（change improve-file-open-harness-affordance-nov26 起普通点击会就地替换 A）。
  await page.locator('.ft-row[title="wrap2.md"]').click({ modifiers: ["Meta"] });
  await expect(page.locator(".modeline-path")).toHaveText("wrap2.md");
  await expect(page.locator(".tab")).toHaveCount(2);

  // 新标签页取**当前应用态**（D1：不是配置默认）
  await scrollToLine(page, CODE_NEEDLE);
  expect(await codeWhiteSpace(), "新标签页必须取当前应用态，而不是退回配置默认").toBe("break-spaces");

  // 切回标签 A：口径仍是翻转后的值（切标签不改变折行口径）。
  // 用 toContainText 而不是逐字相等：上面往 A 里键入过 `x`，而自动保存已移除（M278）——
  // dirty 不会再被定时器清掉，modeline 因此带「（未保存）」后缀。断言的对象是「切回来的是 A」，
  // 路径段是判据（`wrap2.md` 不含子串 `wrap.md`，区分度不受影响）。
  await page.locator(".tab").first().click();
  await expect(page.locator(".modeline-path")).toContainText("wrap.md");
  await scrollToLine(page, CODE_NEEDLE);
  expect(await codeWhiteSpace(), "切标签 MUST NOT 改变折行口径").toBe("break-spaces");
});
