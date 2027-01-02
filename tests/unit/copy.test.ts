// 文案层门禁：全表键名与双语完整性、取值门禁（AST）、
// 占位名与复数、上屏列锁定、语言域纯逻辑。design §4.4 / tasks §3.4 / §7。
//
// `src/copy-data.ts` 是唯一文案源。`src/**` 里除文案表自身外不许再有中文串字面量
//（诊断面与进磁盘的数据有显式豁免，见 `EXEMPT_CATEGORIES`）。
//
// 本层不造 DOM 替身：语言域的纯逻辑经结构注入（`currentLanguage({ lang })`）断言，
// DOM 写入归装配层（与 `tests/unit/theme.test.ts` 的 `currentTheme(root)` 同款分层）。

import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import {
  COPY,
  currentLanguage,
  cronNoticeText,
  formatDate,
  formatNumber,
  formatRelative,
  interpolate,
  languageFromTag,
  languageTag,
  nextLanguage,
  onRelabel,
  placeholders,
  resetRelabels,
  runRelabels,
  t,
  tPlural,
} from "../../src/copy.ts";
import { CRON_NOTICE_COPY } from "../../src/copy-data.ts";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

// ---------------------------------------------------------------------------
// 1）全表完整性和分组子键
// ---------------------------------------------------------------------------

test("文案表：每个键格式合法，中英两列及可选单数档非空", () => {
  assert.ok(Object.keys(COPY).length > 200, "文案表条数异常");
  for (const [key, entry] of Object.entries(COPY)) {
    assert.match(key, /^D[1-9]\d*(?:\.[1-9]\d*)?$/);
    assert.ok(entry.zh.trim(), `${key} 中文列为空`);
    assert.ok(entry.en.trim(), `${key} English 列为空`);
    if (entry.enOne !== undefined) assert.ok(entry.enOne.trim(), `${key} 单数档为空`);
  }
});

test("分组子键从 1 连续编号；含分隔符的单条文案不拆分", () => {
  const keys = new Set(Object.keys(COPY));
  for (const key of keys) {
    const [base, suffix] = key.split(".");
    if (!suffix) continue;
    assert.ok(!keys.has(base), `${base} 同时用作单条和分组`);
    if (Number(suffix) > 1) assert.ok(keys.has(`${base}.${Number(suffix) - 1}`), `${key} 之前缺项`);
  }
  assert.equal(COPY.D67.zh, "Esc / ⌃G 或点击遮罩关闭");
  assert.equal(COPY.D67.en, "Close with Esc / ⌃G or by clicking outside");
});

// ---------------------------------------------------------------------------
// 2）条目形态：占位名同名、上屏列锁定
// ---------------------------------------------------------------------------

test("占位名：每条目的两列占位名集合逐字相同（个数与顺序）", () => {
  for (const [key, entry] of Object.entries(COPY)) {
    const zh = placeholders(entry.zh);
    const en = placeholders(entry.en);
    assert.deepEqual(en, zh, `${key} 的两列占位名不同名（en 列少一个参数就是静默的空格）`);
    if (entry.enOne !== undefined) {
      assert.deepEqual(placeholders(entry.enOne), zh, `${key} 的 enOne 档占位名不同名`);
    }
  }
});

test("上屏列锁定：标签与定位菜单项在 zh 与 en 下都显示 English 列", () => {
  const locked = ["D149", "D150", "D151", "D322", "D946", "D1116", "D1354", "D1355"] as const;
  for (const key of locked) {
    const entry = COPY[key];
    assert.equal(entry.lock, "en", `${key} 必须是上屏列锁定条目`);
    assert.equal(t(key, undefined, "zh"), entry.en, `${key} 在 zh 界面下上屏的必须是锁定列（英文原文）`);
    assert.equal(t(key, undefined, "en"), entry.en);
    assert.notEqual(entry.zh, entry.en, `${key} 的两列是两个不同的串（锁定列 ≠ 沿革备查的措辞）`);
  }
});

test("两列同形条目（D77 / D80 / D114 / D447）不分语言", () => {
  for (const key of ["D77", "D80", "D114", "D447"] as const) {
    assert.equal(COPY[key].zh, COPY[key].en, `${key} 两列应同形`);
    assert.equal(COPY[key].lock, undefined);
  }
});

test("generic 预设标签与引用它的文案用新标签（rename-generic-preset-label-dec09）", () => {
  // 标签换名的依据：Alex 2026-12-09「改。」——generic 预设同时支持 OpenAI 系与 Anthropic Messages
  // 两类 wire，旧标签「OpenAI 兼容」只覆盖一半能力。D725 是标签的唯一真源，D696 / D907 / D937
  // 按同一措辞引用它；这里直接钉住标签本身。
  assert.equal(COPY.D725.zh, "兼容端点（OpenAI / Anthropic）");
  assert.equal(COPY.D725.en, "Compatible endpoint (OpenAI / Anthropic)");
  // 列表行短标签 D1155（Alex 2026-12-09「1」选择的两面口径）：类别词只上列表行，
  // 完整标签仍是添加表单 / 编辑表单头 / 只读预设字段与行 aria-label 的取值。
  assert.equal(COPY.D1155.zh, "兼容端点");
  assert.equal(COPY.D1155.en, "Compatible");
  for (const key of ["D696", "D907", "D937"] as const) {
    const entry = COPY[key];
    assert.ok(entry.zh.includes("兼容端点"), `${key} 的中文列没有引用新预设标签`);
    assert.ok(!entry.zh.includes("OpenAI 兼容"), `${key} 的中文列仍含已退役的「OpenAI 兼容」`);
    assert.ok(entry.en.includes("compatible-endpoint"), `${key} 的 English 列没有引用新预设标签`);
    assert.ok(!entry.en.includes("OpenAI-compatible"), `${key} 的 English 列仍含已退役的 OpenAI-compatible`);
  }
});

test("模型声明指引：D402 / D404 的两列都按 id / effort / vision / window 四字段点名", () => {
  // 与 `HarnessModelSpec` 的 schema 对齐（config.rs：id / effort / vision / window）。
  // 漏 vision 会让用户按提示声明三字段，图片能力永远判为不支持。
  for (const key of ["D402", "D404"] as const) {
    assert.ok(COPY[key].zh.includes("（id / effort / vision / window）"), `${key} 的中文列漏了四字段指引`);
    assert.ok(COPY[key].en.includes("(id / effort / vision / window)"), `${key} 的 English 列漏了四字段指引`);
  }
});

// ---------------------------------------------------------------------------
// 3）t() / tPlural()：插值、缺参、复数
// ---------------------------------------------------------------------------

test("t()：正常插值，缺参报错（不静默留空位），多传参数不报错", () => {
  assert.equal(t("D20", { heading: "标题一" }, "zh"), "标题未找到：标题一");
  assert.equal(t("D20", { heading: "H1" }, "en"), "Heading not found: H1");
  let thrown: unknown;
  try {
    t("D20", {}, "zh");
  } catch (error) {
    thrown = error;
  }
  // 缺参必须抛错，且错误信息带键名与缺失的占位名（不然上屏的是一个查不出来的空槽）
  assert.ok(thrown instanceof Error, "缺参必须抛错");
  assert.ok(thrown.message.includes("D20") && thrown.message.includes("heading"), thrown.message);
  assert.equal(t("D20", { heading: "H1", extra: "x" }, "en"), "Heading not found: H1");
});

test("interpolate()：占位名大小写与重名都按字面替换", () => {
  assert.equal(interpolate("{a}-{a}-{b}", "D0", { a: "1", b: "2" }), "1-1-2");
  assert.throws(() => interpolate("{missing}", "D0", {}));
});

test("tPlural()：en 走 Intl 的 one/other 两档，zh 两档同形", () => {
  const one = { n: 1 };
  const two = { n: 2 };
  assert.equal(tPlural("D99.3", 1, one, "en"), "1 tab");
  assert.equal(tPlural("D99.3", 2, two, "en"), "2 tabs");
  assert.equal(tPlural("D99.3", 1, one, "zh"), "1 个标签");
  assert.equal(tPlural("D99.3", 2, two, "zh"), "2 个标签");
  assert.equal(tPlural("D108", 1, one, "en"), "1 file is no longer in this vault and was skipped");
  assert.equal(tPlural("D108", 3, { n: 3 }, "en"), "3 files are no longer in this vault and were skipped");
});

test("格式化：NumberFormat / DateTimeFormat / RelativeTimeFormat 的两态读数", () => {
  assert.equal(formatNumber(1234, "en"), "1,234");
  assert.equal(formatNumber(1234, "zh"), "1,234");
  const date = new Date(2026, 8, 28);
  assert.equal(formatDate(date, "long", "zh"), "2026年9月28日");
  assert.equal(formatDate(date, "short", "zh"), "9月28日");
  assert.equal(formatDate(date, "long", "en"), "September 28, 2026");
  assert.equal(formatDate(date, "short", "en"), "September 28");
  assert.equal(formatRelative(-5, "minute", "en"), "5 minutes ago");
  assert.equal(formatRelative(-5, "minute", "zh"), "5分钟前");
  assert.equal(formatRelative(-1, "day", "en"), "yesterday");
  assert.equal(formatRelative(-1, "day", "zh"), "昨天");
});

// ---------------------------------------------------------------------------
// 3b）cron 人话提示的 code 取值（M635）
// ---------------------------------------------------------------------------

/** `cron:notice` 的两种载荷形态（M635）：新调用点发 `code` + `params`（文案在这里取），
 *  既有调用点仍直传 `message`——两者都只经 `cronNoticeText` 一个取值口。 */
test("cronNoticeText：登记过的 code 按文案表插值，未登记 / 缺席回落 message", () => {
  // 语言显式传入（与 `errorText` 同款可注入）：两档 code 各自取到不同的条目。
  const identity = cronNoticeText(
    { code: "cron_notify_delivery_failed_identity", params: { count: 3 } },
    "en",
  );
  const generic = cronNoticeText(
    { code: "cron_notify_delivery_failed", params: { count: 3 } },
    "en",
  );
  assert.notEqual(identity, generic, "身份成因与通用成因必须是两条不同的文案");
  assert.ok(identity.includes("signature"), identity);
  assert.ok(!identity.includes("System Settings"), "身份档不把系统设置当出路");
  assert.ok(identity.includes("3") && generic.includes("3"), "count 必须插值");
  assert.equal(
    cronNoticeText({ code: "cron_notify_delivery_failed", params: { count: 2 } }, "zh"),
    "通知连续 2 次投递失败，提醒没有送达。请检查「系统设置 › 通知」里 Lumir 的权限",
  );
  assert.equal(cronNoticeText({ code: "not_registered", message: "直传串" }), "直传串");
  assert.equal(cronNoticeText({ message: "直传串" }), "直传串");
  assert.equal(cronNoticeText({}), "");
});

/** code 是跨语言的一根细线：Rust 发 `code`、TS 按表取文案，任何一侧改名都会让提示**静默**
 *  失去正文（前端取不到键 ⇒ 回落 `message` ⇒ 空串不上屏）。两侧逐字对齐由本用例钉住。 */
test("cron:notice 的 code 两侧对齐：Rust 发出的每个 code 都登记了文案，反之亦然", () => {
  const rust = readFileSync(path.join(root, "src-tauri/src/cron.rs"), "utf8");
  // 两族 code 都扫：投递失败（`cron_notify_*`）与点击被拒（`cron_click_*`，change
  // add-cron-notification-relaunch）。
  const emitted = new Set(
    [...rust.matchAll(/"(cron_(?:notify|click)_[a-z_]+)"/g)].map((match) => match[1]),
  );
  assert.ok(emitted.size >= 2, `Rust 侧扫到的 code 数量异常：${[...emitted].join(",")}`);
  for (const code of emitted) {
    assert.ok(code in CRON_NOTICE_COPY, `${code} 在文案表里没有条目`);
  }
  for (const code of Object.keys(CRON_NOTICE_COPY)) {
    assert.ok(emitted.has(code), `${code} 在 Rust 侧没有发出点（表里多了一条幽灵 code）`);
  }
});

// ---------------------------------------------------------------------------
// 4）语言域纯逻辑（不造 DOM 替身）
// ---------------------------------------------------------------------------
test("语言域：tag ↔ 档位映射、当前语言读取与下一步推导", () => {  assert.equal(languageTag("zh"), "zh-Hans");
  assert.equal(languageTag("en"), "en");
  assert.equal(languageFromTag("zh-Hans"), "zh");
  assert.equal(languageFromTag("zh"), "zh");
  assert.equal(languageFromTag("en"), "en");
  // 读不到 / 不认识 → 默认档，不猜（与 currentTheme 的 null 语义同款：缺失不是第四档）
  assert.equal(languageFromTag(undefined), "en");
  assert.equal(languageFromTag("fr"), "en");
  assert.equal(currentLanguage({ lang: "zh-Hans" }), "zh");
  assert.equal(currentLanguage({ lang: "en" }), "en");
  assert.equal(currentLanguage({}), "en");
  assert.equal(nextLanguage("en"), "zh");
  assert.equal(nextLanguage("zh"), "en");
  assert.notEqual(nextLanguage("en"), nextLanguage("zh"), "两档循环不是空转");
  // 不抛错即可（单测环境的读取口由 tests/unit/register.mjs 钉在 zh——见那里的说明）。
  assert.ok(["en", "zh"].includes(currentLanguage()), "读取口缺失时必须给一个合法档位");
});

test("重绘注册：按注册顺序跑一遍，注册之外没有第二个施加路径", () => {
  resetRelabels();
  const order: number[] = [];
  onRelabel(() => order.push(1));
  onRelabel(() => order.push(2));
  runRelabels();
  assert.deepEqual(order, [1, 2]);
  resetRelabels();
  runRelabels();
  assert.deepEqual(order, [1, 2], "清空后再跑不应有回调");
});

// ---------------------------------------------------------------------------
// 5）取值门禁：src/** 除文案表外零 CJK 字面量（AST 扫描）
// ---------------------------------------------------------------------------

const CJK = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\uff00-\uffef\u3000-\u303f]/;
/** 允许清单**只有文案表自身**（`src/copy*.ts`）。此外只有两类**就地标注**的豁免：
 *  - `log`：只进诊断日志 / 配置告警的串（design §8.2 终裁：诊断面向开发者、语言固定）；
 *  - `data`：进磁盘 / 文档的数据（派生文件名、演示文档的正文）；
 *  - `glyph`：与语言无关的纯字形（如全角加号）。
 *  三类都要在同一行写明 `// i18n-exempt: <类别>`，门禁的输出里会把豁免逐条列出来。 */
const EXEMPT_CATEGORIES = new Set(["log", "data", "glyph"]);

function walkTs(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) {
      if (name === "bindings" || name === "node_modules") continue;
      out.push(...walkTs(full));
    } else if (name.endsWith(".ts")) {
      out.push(full);
    }
  }
  return out;
}

test("取值门禁：src/** 除文案表外零含 CJK 的串字面量（豁免须就地标注类别）", () => {
  const violations: string[] = [];
  const exemptions: string[] = [];
  for (const file of walkTs(path.join(root, "src"))) {
    const rel = path.relative(root, file);
    if (/^src\/copy.*\.ts$/.test(rel)) continue;
    const source = readFileSync(file, "utf8");
    const sourceFile = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
    const lines = source.split("\n");
    const visit = (node: ts.Node): void => {
      if (
        ts.isStringLiteral(node) ||
        ts.isNoSubstitutionTemplateLiteral(node) ||
        ts.isTemplateExpression(node)
      ) {
        // 模板串只取字面片段（`${x}` 里的表达式不是字面量）。
        const text = ts.isTemplateExpression(node)
          ? node.head.text + node.templateSpans.map((span) => span.literal.text).join("")
          : node.text;
        if (CJK.test(text)) {
          const lineIndex = sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile)).line;
          const lineText = lines[lineIndex];
          const marker = /i18n-exempt:\s*(\w+)/.exec(lineText);
          if (marker !== null && EXEMPT_CATEGORIES.has(marker[1])) {
            exemptions.push(`${rel}:${lineIndex + 1} [${marker[1]}]`);
          } else {
            violations.push(`${rel}:${lineIndex + 1} ${JSON.stringify(text.slice(0, 60))}`);
          }
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(sourceFile);
  }
  assert.deepEqual(
    violations,
    [],
    `src/** 里仍有未迁移的中文串字面量（迁移或按类标注 i18n-exempt）`,
  );
  assert.ok(exemptions.length >= 8, `豁免清单异常（${exemptions.length} 条）`);
  // 豁免的类别只能是闭集合里的三种——上面的循环已经过滤，这里留一条可读的输出。
  assert.ok(exemptions.every((e) => /\[(log|data|glyph)\]$/.test(e)));
});
