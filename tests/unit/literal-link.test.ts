// src/preview/links.ts 的字面 URL 入口单测（M272，change bare-url-cmd-click）：
// 形态 2 / 3 / 4（裸 URL / 链接定义行 / 角括号自动链接）的**节点识别、区间与原文**，
// 以及「哪些位置不入选」的负向面（标准链接与图片的 `URL` 子节点、无 scheme 的字面、
// 代码与 HTML 上下文）。用真 `EditorState` + 真 markdown parser（先例
// `list-indent.test.ts` / `cell-geometry.test.ts`）。
//
// 为什么这一层能测：判定只读文档与语法树（`ensureSyntaxTree` + `resolveInner`），不碰
// view、不碰坐标、不碰渲染。装出来的装饰与 ⌘⏎ 的终点归 chromium 场景
//（`tests/visual/scenes/render-link.spec.ts`）与真机场景 54。
//
// 负向断言一律配正观测（REVIEW.md 「读不到当成空」条）：每组「不入选」的用例旁边都有一条同文档里
// 命中成功的对照，否则「查询恒返回 null」也能让全部断言绿。

import { test } from "node:test";
import assert from "node:assert/strict";
import { EditorState } from "@codemirror/state";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { GFM } from "@lezer/markdown";
import { syntaxTree } from "@codemirror/language";
import { literalLinkAt, literalLinkOfNode } from "../../src/preview/links.ts";
import { completeTree } from "./syntax-tree.ts";

const MD = [markdown({ base: markdownLanguage, extensions: [GFM] })];

/** 已 `completeTree` 的真 EditorState（被测的 `literalLinkAt` 读语法树快照——见
 *  `syntax-tree.ts` 的文件头）。 */
function stateOf(doc: string): EditorState {
  return completeTree(EditorState.create({ doc, extensions: MD }));
}

/** 在 `needle` 首次出现处（+ offset）查询字面 URL。 */
function hit(doc: string, needle: string, offset = 0) {
  const at = doc.indexOf(needle);
  assert.ok(at >= 0, `fixture 里找不到 ${JSON.stringify(needle)}`);
  return literalLinkAt(stateOf(doc), at + offset);
}

// ---------------------------------------------------------------------------
// 形态 2：裸 URL
// ---------------------------------------------------------------------------

test("裸 URL：命中 URL 节点自身，尾标落在它末尾，露出范围就是它自己", () => {
  const doc = "正文里的 https://example.invalid/bare 是裸 URL。\n";
  const link = hit(doc, "https://example.invalid/bare");
  assert.ok(link, "段落里的裸 URL 应入选");

  const from = doc.indexOf("https://");
  const to = from + "https://example.invalid/bare".length;
  assert.deepEqual([link.from, link.to], [from, to]);
  assert.equal(link.target, "https://example.invalid/bare");
  assert.deepEqual(link.form, { kind: "external", url: "https://example.invalid/bare" });
  assert.equal(link.markAt, to, "尾标插在 URL 末尾（URL 本身是原文，没有任何隐藏）");
  assert.deepEqual([link.revealFrom, link.revealTo], [from, to], "显露范围就是 URL 自己");
  assert.deepEqual(link.angleMarks, []);

  // 光标落在 URL 中间任意位置都能命中（起点与末位各一条）
  assert.ok(hit(doc, "https://example.invalid/bare", 0), "起点");
  assert.ok(hit(doc, "https://example.invalid/bare", "https://example.invalid/bare".length - 1), "末位前一个字符");
});

// 裸 URL 的**文本边界**（change fix-bare-url-cjk-boundary-nov21）：GFM 的 `urlRE` 路径段是
// `[^\s<]*`，CJK / 全角字符会被吞进 `URL` 节点。链接层在**首个 CJK / 全角字符**前截断——
// 裸 URL 后面紧跟的这类字符是正文，不是链接目标。显式语法（角括号 / 定义行）不裁：那里的
// URL 有定界符。**不是**「首个非 ASCII」：café / 西里尔 / 希腊等其它 Unicode 路径必须保留。
test("裸 URL 后紧邻中文：目标在首个 CJK 字符前结束，中文不参与装饰", () => {
  const doc = "正文 https://example.invalid/abc中文说明 后续\n";
  const link = hit(doc, "https://example.invalid/abc");
  assert.ok(link, "ASCII 前缀仍应入选");
  const ascii = "https://example.invalid/abc";
  const from = doc.indexOf(ascii);
  const cut = doc.indexOf("中文");

  assert.equal(link.target, ascii, "中文不得进入链接目标");
  assert.deepEqual(link.form, { kind: "external", url: ascii }, "打开目标同样是 ASCII 前缀");
  assert.deepEqual([link.from, link.to], [from, cut], "装饰区间止于中文之前");
  assert.equal(link.markAt, cut, "尾标落在 ASCII 前缀末尾");
  assert.deepEqual([link.revealFrom, link.revealTo], [from, cut], "显露范围同样不含中文");

  // 区分度：中文内部的位置不再命中；剪切之前的最后一位仍命中（末位口径不变）。
  assert.equal(literalLinkAt(stateOf(doc), cut + 1), null, "中文字符内部不是链接");
  assert.ok(literalLinkAt(stateOf(doc), cut), "ASCII 末位仍算在链接上");
});

test("裸 URL 的 CJK / 全角边界矩阵：Han / 假名 / 谚文 / 全角标点 / 全角字母", () => {
  const prefix = "https://example.invalid/abc";
  for (const [label, tail] of [
    ["中文", "中文说明"],
    ["日文假名", "かなカナ"],
    ["谚文", "한국어"],
    ["全角标点", "，后续"],
    ["全角字母", "ＡＢＣ"],
  ]) {
    const doc = `正文 ${prefix}${tail} 后续\n`;
    const link = hit(doc, prefix);
    assert.ok(link, `${label}：ASCII 前缀应入选`);
    assert.equal(link.target, prefix, `${label}：CJK / 全角字符不得进入目标`);
    assert.equal(link.to, doc.indexOf(tail), `${label}：目标在该字符之前结束`);
  }
});

// 收窄处再按 GFM 的尾随标点规则剔除（change fix-panel-bare-url-cjk-dec13）：lezer 只在 URL 节点末尾修剪 `? ! . , : * _ ~`、
// 不配对的 `)`、实体引用 `&…;`；节点被 CJK 延长后紧贴 CJK 之前的这些标点不在末尾，收窄后补剔，使「后面没有中文时被剔除的标点，
// 后面是中文时同样被剔除」。配对括号与其它 ASCII 字符不受影响。
test("裸 URL 紧贴 CJK 之前的尾随标点：GFM 会剔除的不进目标，配对括号与其它字符留在目标里", () => {
  const prefix = "https://example.invalid/abc";
  const trimmed = [".", ",", "!", "?", ":", "*", "_", "~", ".,!?", ")", ").", "&amp;", "&#38;", "&#x26;"];
  for (const suffix of trimmed) {
    const doc = `正文 ${prefix}${suffix}中文说明 后续\n`;
    const link = hit(doc, prefix);
    assert.ok(link, `${JSON.stringify(suffix)}：ASCII 前缀应入选`);
    assert.equal(link.target, prefix, `${JSON.stringify(suffix)}：尾随标点不得留在目标里`);
    assert.equal(link.to, doc.indexOf(prefix) + prefix.length, `${JSON.stringify(suffix)}：装饰区间止于标点之前`);
    assert.equal(literalLinkAt(stateOf(doc), link.to + 1), null, `${JSON.stringify(suffix)}：被剔除的标点不是链接`);
  }
  const kept: [string, string][] = [
    ["(b)", "(b)"], ["(b).", "(b)"], ["(b)).", "(b)"], ["-", "-"], ["=", "="], ["/", "/"], ["#", "#"], ["%41", "%41"],
  ];
  for (const [suffix, keep] of kept) {
    const doc = `正文 ${prefix}${suffix}中文说明 后续\n`;
    const link = hit(doc, prefix);
    assert.ok(link, `${suffix}：应入选`);
    assert.equal(link.target, prefix + keep, `${suffix}：配对括号 / 其它 ASCII 字符留在目标里`);
  }
  // 对照：同样的后缀后面没有中文时，lezer 自己的修剪给出同一个目标（规则与 GFM 自身一致，不是另造一套）。
  for (const suffix of [...trimmed, ...kept.map(([s]) => s)]) {
    const plain = hit(`正文 ${prefix}${suffix} 后续\n`, prefix);
    const cjk = hit(`正文 ${prefix}${suffix}中文 后续\n`, prefix);
    assert.ok(plain && cjk, `${JSON.stringify(suffix)}：两种写法都应入选`);
    assert.equal(cjk.target, plain.target, `${JSON.stringify(suffix)}：后面是中文与后面没有中文，目标一致`);
  }
});

test("裸 URL 的 Unicode 路径：重音拉丁 / 西里尔 / 希腊等非 CJK 字符完整保留", () => {
  for (const path of ["café", "naïve", "über", "путь", "δοκιμή"]) {
    const url = `https://example.invalid/${path}`;
    const doc = `正文 ${url} 后续\n`;
    const link = hit(doc, url);
    assert.ok(link, `${path}：合法 Unicode 路径应入选`);
    assert.equal(link.target, url, `${path}：不得被 CJK 边界误裁`);
    assert.equal(link.to, doc.indexOf(url) + url.length);
  }
});

test("裸 URL 的查询 / 路径：ASCII 部分完整保留，首个 CJK / 全角字符终止", () => {
  // 拉丁合法字符与查询参数（`_ - . / ? = & # %`）逐字保留。
  const latin = "https://example.invalid/a_b-c.d/e?x=1&y=2#frag";
  const latinDoc = `正文 ${latin} 后续\n`;
  const latinLink = hit(latinDoc, latin);
  assert.ok(latinLink);
  assert.equal(latinLink.target, latin, "拉丁 URL 合法字符不得被边界规则误裁");

  // 查询值里的裸中文终止在中文之前；`?q=` 仍属于目标（不发明「把悬空查询也删掉」的规则）。
  const queryDoc = "正文 https://example.invalid/path?q=中文&x=1 后续\n";
  const queryLink = hit(queryDoc, "https://example.invalid/path?q=");
  assert.ok(queryLink);
  assert.equal(queryLink.target, "https://example.invalid/path?q=");
  assert.equal(queryLink.to, queryDoc.indexOf("中文"));

  // 百分号编码的中文路径 / 查询是 ASCII，完整保留——这是中文 URL 的受支持形态。
  const encoded = "https://example.invalid/%E8%B7%AF%E5%BE%84?q=%E4%B8%AD";
  const encodedDoc = `正文 ${encoded} 后续\n`;
  const encodedLink = hit(encodedDoc, encoded);
  assert.ok(encodedLink, "百分号编码的中文 URL 应完整入选");
  assert.equal(encodedLink.target, encoded);
});

test("显式 URL 语法不裁：角括号自动链接与定义行保留完整中文目标", () => {
  // 角括号与定义行是**显式的 URL 定界语法**：这里的中文是 URL 的一部分，不是正文。
  const angleDoc = "<https://example.invalid/中文>\n";
  const angle = hit(angleDoc, "https://example.invalid/中文");
  assert.ok(angle, "角括号自动链接应入选");
  assert.equal(angle.target, "https://example.invalid/中文");
  assert.equal(angle.to, angleDoc.indexOf(">"));

  const defDoc = "[home]: https://example.invalid/中文\n";
  const def = hit(defDoc, "https://example.invalid/中文");
  assert.ok(def, "定义行 URL 应入选");
  assert.equal(def.target, "https://example.invalid/中文");
  assert.equal(def.to, defDoc.indexOf("\n"));
});

test("三种形态的两个端点都能命中：起点与末位（渲染态下用户认的「在链接上」）", () => {
  // 起点：见下一条（选区复位到 0 的现场）。
  // 末位：`<https://x>|` 里 `>` 那个位置（= URL 节点的 `to`）在渲染态下就是 URL 文本的末尾
  // ——两侧 `resolveInner` 都取不到 URL，靠 literalLinkAt 的末位补判命中（M272 真实桌面
  // 验收实测到：光标停在自动链接末位按 ⌘⏎ 原本无反应）。
  const cases: Array<[label: string, doc: string, url: string]> = [
    ["裸 URL", "正文 https://example.invalid/bare 在此。\n", "https://example.invalid/bare"],
    ["定义行", "[homepage]: https://example.invalid/home\n", "https://example.invalid/home"],
    ["角括号自动链接", "<https://example.invalid/auto>\n", "https://example.invalid/auto"],
  ];
  for (const [label, doc, url] of cases) {
    const from = doc.indexOf(url);
    const state = stateOf(doc);
    assert.ok(literalLinkAt(state, from), `${label}：起点命中`);
    assert.equal(
      literalLinkAt(state, from + url.length)?.form.url,
      url,
      `${label}：末位（URL 节点 to）命中`,
    );
    // 相邻位置的区分度：末位**之后**一个位置不再算（下一字符是空格 / `>` / 换行）
    assert.equal(literalLinkAt(state, from + url.length + 1), null, `${label}：末位之后不命中`);
  }
});

test("文档首字符即裸 URL：光标在 0（打开文件时选区复位的位置）同样命中", () => {
  // 与 standardLinkAt 的同款两侧试起点：`resolveInner(0, 0)` 给的是 Paragraph，
  // 只有 side 1 才从该位置开始取。这条断了的表现是 ⌘⏎ 静默无反应。
  const doc = "https://example.invalid/first\n\n后续正文。\n";
  const link = literalLinkAt(stateOf(doc), 0);
  assert.ok(link, "文档起点处的裸 URL 应命中");
  assert.deepEqual([link.from, link.to], [0, "https://example.invalid/first".length]);
});

// ---------------------------------------------------------------------------
// 形态 3：链接定义行
// ---------------------------------------------------------------------------

test("链接定义行：只装饰 URL 部分，`[tag]: ` 前缀不是链接本体", () => {
  const doc = "[homepage]: https://example.invalid/home\n\n正文。\n";
  const link = hit(doc, "https://example.invalid/home");
  assert.ok(link, "定义行的 URL 应入选");

  const from = doc.indexOf("https://");
  assert.equal(link.from, from, "前缀 `[homepage]: ` 不在装饰区间内（D3）");
  assert.equal(link.to, from + "https://example.invalid/home".length);
  assert.deepEqual(link.form, { kind: "external", url: "https://example.invalid/home" });
  assert.equal(link.markAt, link.to);
  // 显露范围是整条定义行：光标落在 `[homepage]` 上也算「在编辑这条链接」
  assert.deepEqual([link.revealFrom, link.revealTo], [0, doc.indexOf("\n\n")]);
});

test("定义行嵌在引用块 / 列表项内同样入选（形态 3 的嵌套形态）", () => {
  for (const doc of [
    "> [homepage]: https://example.invalid/quoted\n",
    "- [homepage]: https://example.invalid/item\n",
  ]) {
    const link = hit(doc, "https://");
    assert.ok(link, `${JSON.stringify(doc)} 里的定义行应入选`);
    assert.equal(link.target, doc.slice(doc.indexOf("https://")).trim());
  }
});

// ---------------------------------------------------------------------------
// 形态 4：角括号自动链接
// ---------------------------------------------------------------------------

test("角括号自动链接：只装饰 URL 部分，两个尖括号被标记为待隐藏", () => {
  const doc = "<https://example.invalid/angle>\n";
  const link = hit(doc, "https://example.invalid/angle");
  assert.ok(link, "`<…>` 自动链接应入选（D1 推荐项）");

  assert.deepEqual([link.from, link.to], [1, doc.indexOf(">")], "装饰区间不含尖括号");
  assert.equal(link.target, "https://example.invalid/angle");
  assert.deepEqual(
    link.angleMarks.map((m) => doc.slice(m.from, m.to)),
    ["<", ">"],
    "两个 LinkMark 交给装饰层隐藏（按标准链接隐藏 `[` / `(` 同款）",
  );
  assert.equal(link.markAt, doc.indexOf(">") + 1, "尾标落在 `Autolink` 末尾（`>` 之后）");
  assert.deepEqual([link.revealFrom, link.revealTo], [0, doc.length - 1], "显露范围含尖括号");
});

// ---------------------------------------------------------------------------
// 负向面：哪些 `URL` 节点不入选（每条都配同文档里的正观测）
// ---------------------------------------------------------------------------

test("标准链接与图片的 `URL` 子节点不入选（形态 1 与 `Image` 各自的面）", () => {
  const doc = [
    "[示例站点](https://example.invalid/site)",
    "![图](https://example.invalid/img.png)",
    "正文里的 https://example.invalid/bare 是裸 URL。",
    "",
  ].join("\n\n");

  // 负向：标准链接的目标
  const site = doc.indexOf("https://example.invalid/site");
  assert.equal(literalLinkAt(stateOf(doc), site), null, "标准链接的目标 URL 不归本入口");
  const bare = doc.indexOf("https://example.invalid/bare");
  assert.ok(literalLinkAt(stateOf(doc), bare), "同一份文档里的裸 URL 仍是正观测");
});

test("标准链接标签里的 URL 也不入选（祖先链上有 `Link`）", () => {
  // `[**https://x**](note.md)`：URL 在标签内，祖先链是 StrongEmphasis → Link。
  const doc = "[**https://example.invalid/in-label**](note.md)\n\n正文 https://example.invalid/bare 在此。\n";
  assert.equal(literalLinkAt(stateOf(doc), doc.indexOf("https://example.invalid/in-label")), null);
  assert.ok(literalLinkAt(stateOf(doc), doc.indexOf("https://example.invalid/bare")), "正观测");
});

test("方括号文本（无 `(target)`）里的角括号自动链接照常入选（方括号不是标准链接，change fix-emphasis-nested-inline-dec12）", () => {
  // `[甲 <https://x> 乙]`：外层 `Link` 没有 `(target)`（standardLinkParts 为空），里面的 Autolink 按普通文本处理。
  const doc = "[甲 <https://example.invalid/in-bracket> 乙]\n\n[**https://example.invalid/in-label**](note.md)\n";
  const hit = literalLinkAt(stateOf(doc), doc.indexOf("https://example.invalid/in-bracket"));
  assert.ok(hit, "方括号文本里的角括号自动链接应入选");
  assert.equal(hit.target, "https://example.invalid/in-bracket");
  // 对照：标准链接标签里的 URL 仍不入选（同一份文档）
  assert.equal(literalLinkAt(stateOf(doc), doc.indexOf("https://example.invalid/in-label")), null);
});

test("图片目标的 URL 不入选（`Image` 剪枝）", () => {
  const doc = "![图](https://example.invalid/img.png)\n\n正文里的 https://example.invalid/bare 在此。\n";
  assert.equal(literalLinkAt(stateOf(doc), doc.indexOf("https://example.invalid/img.png")), null);
  assert.ok(literalLinkAt(stateOf(doc), doc.indexOf("https://example.invalid/bare")), "正观测");
});

test("无 scheme 的字面 URL 与白名单外 scheme 一律不入选（分类复用，不另写 scheme 清单）", () => {
  const cases: Array<[label: string, literal: string]> = [
    ["GFM 的字面域名", "www.example.invalid"],
    ["裸邮箱", "someone@example.invalid"],
    ["白名单外 scheme", "xmpp:someone@example.invalid"],
  ];
  for (const [label, literal] of cases) {
    const doc = `正文 ${literal} 在此。\n\n另一处 https://example.invalid/bare 与 [ref]: https://example.invalid/def\n`;
    assert.equal(
      literalLinkAt(stateOf(doc), doc.indexOf(literal)),
      null,
      `${label}（${literal}）不应入选——判成 vault 内资产 / blocked 都不是外链语义`,
    );
    assert.ok(literalLinkAt(stateOf(doc), doc.indexOf("https://example.invalid/bare")), `${label}：正观测（裸 URL）`);
  }
  // 大写字面的 scheme（`HTTPS://…`）同样不入选——**不是我们的收窄**：GFM 的字面形态只认小写
  // `http://` / `https://` / `mailto:`，那种写法根本不产出 `URL` 节点（实测：整段只剩
  // Paragraph）。分类的 scheme 判定仍是大小写不敏感（`classifyLinkTarget` 单测与
  // `render-link.spec.ts` 的形态矩阵都钉着），只是裸文本这条路走不到它。
  assert.equal(
    literalLinkAt(stateOf("正文 HTTPS://example.invalid/upper 在此。\n"), 3),
    null,
    "GFM 不给大写字面产出 URL 节点",
  );
  // 白名单内的三种写法都入选
  for (const literal of ["http://example.invalid/plain", "mailto:someone@example.invalid"]) {
    const doc = `正文 ${literal} 在此。\n`;
    const link = literalLinkAt(stateOf(doc), doc.indexOf(literal));
    assert.ok(link, `${literal} 应入选`);
    assert.equal(link.form.kind, "external");
  }
});

test("代码与 HTML 上下文里没有 `URL` 节点（语法树天然排除），同文档的裸 URL 仍是正观测", () => {
  const doc = [
    "```js",
    "const url = 'https://example.invalid/in-fence';",
    "```",
    "",
    "`https://example.invalid/in-code`",
    "",
    "<!-- https://example.invalid/in-comment -->",
    "",
    "正文 https://example.invalid/bare 在此。",
    "",
  ].join("\n");
  for (const literal of ["https://example.invalid/in-fence", "https://example.invalid/in-code", "https://example.invalid/in-comment"]) {
    assert.equal(literalLinkAt(stateOf(doc), doc.indexOf(literal)), null, `${literal} 不应入选`);
  }
  assert.ok(literalLinkAt(stateOf(doc), doc.indexOf("https://example.invalid/bare")), "正观测");
});

test("frontmatter 内的 URL 会被查询命中——挡掉它的是装饰层的 frontmatter 剪枝", () => {
  // 这条钉住的是**职责分界**（design §6.2）：语法树不认识 frontmatter，URL 节点确实在那里；
  // `inFrontmatter` 剪枝在装饰循环的第一句生效，因此「不装饰」是剪枝顺序的产物，
  // MUST NOT 被读成「语法树会排除它」。装饰侧的行为由视觉场景断言。
  const doc = "---\ntitle: 标题\nlink: https://example.invalid/in-fm\n---\n\n正文 https://example.invalid/bare 在此。\n";
  const inFm = literalLinkAt(stateOf(doc), doc.indexOf("https://example.invalid/in-fm"));
  assert.ok(inFm, "查询层命中（装饰层负责剪枝）");
  assert.equal(inFm.form.kind, "external");
  assert.ok(literalLinkAt(stateOf(doc), doc.indexOf("https://example.invalid/bare")), "正观测");
});

// ---------------------------------------------------------------------------
// 节点级入口：直接喂节点（装饰层用的就是这一条）
// ---------------------------------------------------------------------------

test("literalLinkOfNode 对非 URL 节点返回 null（装饰循环按节点名分派）", () => {
  // 装饰层的 `URL` 分支把 ref.node 喂进来；喂进别种节点（这里是整棵树的 Document）
  // 必须得到 null——否则那个分支会误伤任何节点。
  const state = stateOf("正文里的 https://example.invalid/bare 是裸 URL。\n");
  assert.equal(literalLinkOfNode(syntaxTree(state).topNode, state.doc), null);
});
