import { expect, test, type Page } from "@playwright/test";
import { stubTauri } from "./tauri-stub";
import { decodeScreenshot, dominantColor, formatColor } from "../../../scripts/acceptance/lib/pixel.mjs";
// Guards: openspec:ui-design-system/eink 降级规则
// Guards: docs/specs/design-tokens-v1.md#eink 规则（显式，不是散落的值）
// Guards: openspec:ui-design-system/三主题与主题选择

// eink 降级规则逐条落地（change restyle-ui-tokens-v1，tasks §7.1）：
// tokens 文档 §eink 规则 的 9 条各自至少一条计算属性断言。主题经桩的 `config.theme`
// 走真实配置通道（见 restyle-theme.spec.ts 的文件头）。
//
// 逐条对号：
//   ① 色彩退场（含 tint = transparent）        → 「规则①」
//   ② 字重 / 明度承担对比（keyword 700、comment 灰）→ 「规则②」
//   ③ 实心黑 hairline（结构档黑、层次档保留灰）  → 「规则③」
//   ④ 选中态 = 明度带 + 黑字（组件内次级元素取 --sel-text） → 「规则④」
//   ⑤ 浅底区块翻白底黑框（代码块 / fm）         → 「规则⑤」
//   ⑥ chip 描边化                              → 「规则⑥」
//   ⑦ 阴影退场                                  → 「规则⑦」
//   ⑧ 强调档改由线宽承担（1.2–1.6px；状态切换用不占布局的描边）→ 「规则⑧」
//   ⑨ wikilink 药丸降级为下划线                 → 「规则⑨」

const DOC = [
  "---",
  "title: 主题",
  "status: open",
  "---",
  "",
  "# 标题",
  "",
  "正文含 [[guide]] 链接。",
  "",
  "```js",
  "// 注释",
  "const x = 1;",
  "```",
  "",
  "> [!note] 提示",
  "> callout 正文。",
  "",
].join("\n");

/** code 模式侧的 fixture（M376）：整文件代码走与围栏不同的渲染路径（editor.ts 的
 *  syntaxHighlighting），规则② 的断言必须在这一侧另落一份（backlog M220 建条的闭环判据）。 */
const CODE_DOC = ["// 小工具示例", 'import { createHash } from "node:crypto";', "", "const LIMIT = 42;", ""].join("\n");

const VAULT = {
  entries: [
    { path: "doc.md", kind: "file", size: DOC.length, mtime_ms: 0 },
    { path: "guide.md", kind: "file", size: 8, mtime_ms: 0 },
  ],
  files: { "doc.md": DOC, "guide.md": "# Guide\n" },
  links: {
    "[[guide]]": {
      status: "resolved",
      path: "guide.md",
      candidates: [],
      embed_target: null,
      anchor: { status: "none", heading: null, line: null },
    },
  },
};

async function openEink(page: Page): Promise<void> {
  await stubTauri(page, { ...VAULT, config: { theme: "eink" } });
  await page.goto("/");
  await expect.poll(() => page.evaluate(() => document.documentElement.dataset.theme)).toBe("eink");
  await page.locator('.ft-row[title="doc.md"]').click();
  await expect(page.locator(".cm-content")).toContainText("正文含");
}

/** 同一份文档、eink、code 模式（M376）：打开 .ts 整文件，语法高亮走 code 模式路径。 */
async function openEinkCode(page: Page): Promise<void> {
  await stubTauri(page, {
    entries: [{ path: "util.ts", kind: "file", size: CODE_DOC.length, mtime_ms: 0 }],
    files: { "util.ts": CODE_DOC },
    config: { theme: "eink" },
  });
  await page.goto("/");
  await expect.poll(() => page.evaluate(() => document.documentElement.dataset.theme)).toBe("eink");
  await page.locator('.ft-row[title="util.ts"]').click();
  await expect(page.locator(".cm-content")).toContainText("createHash");
}

/** 同一份文档、eink、代码块**折行档**（`editor.code_block_wrap: true`）：此时横滚容器不装，
 *  规则⑤ 的落点从容器换到 slot（M295）。 */
async function openEinkWrapped(page: Page): Promise<void> {
  await stubTauri(page, { ...VAULT, config: { theme: "eink", code_block_wrap: true } });
  await page.goto("/");
  await expect.poll(() => page.evaluate(() => document.documentElement.dataset.theme)).toBe("eink");
  await page.locator('.ft-row[title="doc.md"]').click();
  await expect(page.locator(".cm-content")).toContainText("正文含");
}

/** token 的**计算值**：把 `var(--x)` 落到一个探针元素的 background 上再读回。
 *
 *  为什么不直接 `getPropertyValue`：自定义属性的原文形态不保证可比——Chromium 会把颜色类取值
 *  按其最短形式序列化（本仓 eink 块写 `#000000`，读回是 `#000`），拿字面量比会在「其实相等」时红。
 *  落到计算属性上则两侧都是 `rgb(...)` / `rgba(...)`（transparent 读得到 alpha），与取值写法解耦。 */
function tokenColors(page: Page, names: string[]) {
  return page.evaluate((list: string[]) => {
    const probe = document.createElement("span");
    document.body.appendChild(probe);
    const values: Record<string, string> = {};
    for (const name of list) {
      probe.style.backgroundColor = `var(${name})`;
      values[name] = getComputedStyle(probe).backgroundColor;
    }
    probe.remove();
    return values;
  }, names);
}

/** eink 作用域里的线宽声明（CSSOM 原文）。见「规则⑧」的说明：亚像素 border-width 在
 *  deviceScaleFactor=1 下会被向下取整到整数设备像素，计算值判不出 1.4px 与 1px 的差别。 */
function einkBorderWidthDeclarations(page: Page, widths: string[]) {
  return page.evaluate((wanted: string[]) => {
    const hits: string[] = [];
    for (const sheet of [...document.styleSheets]) {
      for (const rule of [...(sheet.cssRules ?? [])]) {
        const text = rule.cssText ?? "";
        if (!text.includes('data-theme="eink"')) continue;
        for (const width of wanted) {
          if (text.includes(`border-width: ${width}`) || text.includes(`border-bottom-width: ${width}`)) {
            hits.push(text);
          }
        }
      }
    }
    return hits;
  }, widths);
}

const SEMANTIC = ["--accent", "--run", "--ok", "--pending", "--danger", "--tk-k", "--tk-s", "--tk-n"];
const TINTS = ["--accent-tint", "--ok-tint", "--pending-tint", "--danger-tint"];

test("规则①：色彩退场——语义色全黑，全部 tint = transparent", async ({ page }) => {
  await openEink(page);
  const colors = await tokenColors(page, [...SEMANTIC, ...TINTS]);
  for (const name of SEMANTIC) {
    expect(colors[name], `${name} 应解析为纯黑`).toBe("rgb(0, 0, 0)");
  }
  for (const name of TINTS) {
    expect(colors[name], `${name} 应为透明（无 alpha 之外的分量）`).toBe("rgba(0, 0, 0, 0)");
  }
  // 正文文字黑、底色白（eink 的对比全部来自明度与字重）
  const surfaces = await tokenColors(page, ["--text", "--content-bg"]);
  expect(surfaces["--text"]).toBe("rgb(0, 0, 0)");
  expect(surfaces["--content-bg"]).toBe("rgb(255, 255, 255)");
});

test("规则②：字重 / 明度承担对比——keyword 700、comment 灰", async ({ page }) => {
  await openEink(page);
  const keyword = page.locator(".cm-lp-tok-keyword").first();
  await expect(keyword).toBeVisible();
  const now = await page.evaluate(() => ({
    weight: getComputedStyle(document.querySelector(".cm-lp-tok-keyword")!).fontWeight,
    color: getComputedStyle(document.querySelector(".cm-lp-tok-keyword")!).color,
    comment: getComputedStyle(document.querySelector(".cm-lp-tok-comment")!).color,
  }));
  expect(now.weight).toBe("700");
  expect(now.color).toBe("rgb(0, 0, 0)");
  expect(now.comment).toBe("rgb(110, 110, 110)");
  // 明度差成立：注释（灰）与代码（黑）不同明度
  expect(now.comment).not.toBe(now.color);
});

test("规则②（code 模式侧，M376）：eink 下 code 模式 keyword 计算字重 700、颜色归属 --tk-k", async ({ page }) => {
  // backlog M220 建条的闭环判据：围栏侧断言（上一条用例）不能替代——code 模式走另一条
  // 渲染路径（editor.ts 的 syntaxHighlighting），着色真源迁到 theme.ts 的 CSS 后两侧
  // 共用一份 `.cm-lp-tok-*` 规则，`:root[data-theme="eink"]` 限定随之在两侧同档生效。
  await openEinkCode(page);
  // 在场判据先行（REVIEW.md 「读不到当成空」条：读不到 ≠ 为空）：code 模式的 keyword span 必须带
  // `.cm-lp-tok-keyword` 类名——这正是「迁移到 class 表形态」的直接证据；迁移前 code 模式
  // 的 span 只带 CM 生成的匿名类，本条 locator 为零命中、用例必红（先红后绿的红半）。
  const keywords = page.locator(".cm-content .cm-lp-tok-keyword");
  await expect
    .poll(() => keywords.count(), { message: "code 模式应出现 .cm-lp-tok-keyword span（语法高亮完成后）" })
    .toBeGreaterThan(0);
  const keyword = keywords.first();
  await expect(keyword).toHaveText("import");
  await expect
    .poll(() => keyword.evaluate((el) => getComputedStyle(el).fontWeight), { message: "eink code 模式 keyword 字重" })
    .toBe("700");
  // 归属判据第一层（M293 同款）：元素计算色 == 归属 token --tk-k 的计算值（eink 下为纯黑）。
  const tokens = await tokenColors(page, ["--tk-k"]);
  const readColor = () => keyword.evaluate((el) => getComputedStyle(el).color);
  expect(await readColor(), "code 模式 keyword 颜色 == --tk-k").toBe(tokens["--tk-k"]);
  // 归属判据第二层：把 --tk-k 临时改成探测色，元素颜色 MUST 跟着变（写死字面值不会变）；
  // 撤掉覆盖后 MUST 复原。token 色无 CSS transition，计算值同步可读，无需等过渡落定。
  const PROBE = "rgb(7, 8, 9)";
  await page.evaluate((value) => document.documentElement.style.setProperty("--tk-k", value), PROBE);
  await expect.poll(readColor, { message: "探测 --tk-k 后 code 模式 keyword 颜色 MUST 跟着变" }).toBe(PROBE);
  await page.evaluate(() => document.documentElement.style.removeProperty("--tk-k"));
  await expect.poll(readColor, { message: "探测撤除后 MUST 复原为 --tk-k 原值" }).toBe(tokens["--tk-k"]);
});

test("规则③：hairline——结构档实心黑、层次档保留灰", async ({ page }) => {
  await openEink(page);
  const borders = await tokenColors(page, ["--border", "--border-soft"]);
  expect(borders["--border"]).toBe("rgb(0, 0, 0)");
  expect(borders["--border-soft"]).toBe("rgb(185, 185, 185)");
  // 结构档真的落在某个平铺表面的边线上（token 有消费者），且比层次档深
  const sidebarBorder = await page.locator(".pane-filetree").evaluate((el) => getComputedStyle(el).borderRightColor);
  expect(sidebarBorder).toBe("rgb(0, 0, 0)");
});

test("规则④（M291 收窄）：选中态 = 明度带 + 黑字，反白整条退场", async ({ page }) => {
  // **口径变化（M291，Alex 2026-09-28 裁决）**：eink 的选中态不再反白。原设计是「`--sel` 纯黑 +
  // `--sel-text` 白字」，但它两条实现路径都不可靠：① chrome 侧的反白要逐表面排除 `:hover`
  // （`--hover` 会压过选中底色 ⇒ 白字压浅底，Alex 原话「现在是白字灰底，我人眼几乎看不清字是什么」）；
  // ② 编辑器侧的反白只能落在原生选区的 `::selection { color }` 上，装饰重建（显露）后的文字
  // 拿不到它。改为规则②的合法手段：`--sel` = 明度带 `#b9b9b9`、`--sel-text` = 正文黑字。
  // 理由与读数：docs/specs/design-tokens-v1.md §eink 规则④ / §编辑器选区带；判据在
  // tests/visual/scenes/m291-selection-contrast.spec.ts（chrome 侧含 hover 组合 + 区分度自证）。
  await openEink(page);
  // 指针移开文件树：悬停底色（`--hover`）在同一心智模型下压过选中底色（`.ft-row:hover` 声明在
  // `.ft-row.is-current` 之后），指针停在该行上时读到的不是本规则要验的形态。
  await page.mouse.move(640, 700);
  const row = page.locator(".ft-row.is-current").first();
  await expect(row).toHaveCount(1);
  // 过渡（0.1s）落定后再读
  await expect
    .poll(() => row.evaluate((el) => getComputedStyle(el).backgroundColor), { message: "选中行底色 = --sel（明度带）" })
    .toBe("rgb(185, 185, 185)");
  expect(await row.evaluate((el) => getComputedStyle(el.querySelector(".ft-name")!).color)).toBe("rgb(0, 0, 0)");
  // 次级元素（caret / 当前标记）与文字一样取 --sel-text——行内没有颜色继承链
  const secondary = await row.evaluate((el) => {
    const caret = el.querySelector(".ft-caret");
    const mark = el.querySelector(".ft-current-mark");
    return {
      caret: caret ? getComputedStyle(caret).color : null,
      mark: mark ? getComputedStyle(mark).color : null,
    };
  });
  for (const [name, value] of Object.entries(secondary)) {
    if (value !== null) expect(value, `${name} 也应取 --sel-text（行内没有颜色继承链）`).toBe("rgb(0, 0, 0)");
  }
  // 配套：悬停态（`:hover` 压过选中底色、底色回到 --hover）文字同样可读——M291 起这不再需要
  // 任何 `:not(:hover)` 排除条款兜底（前景是黑字，两种状态都可读）。
  await row.hover();
  await expect
    .poll(() => row.evaluate((el) => getComputedStyle(el).backgroundColor), { message: "悬停态底色 = --hover" })
    .toBe("rgba(0, 0, 0, 0.06)");
  expect(
    await row.evaluate((el) => getComputedStyle(el.querySelector(".ft-name")!).color),
    "悬停态文字必须可读",
  ).toBe("rgb(0, 0, 0)");
  // token 层：选中前景只由 eink 定义（light / dark 不写这一条）；M291 起该档两个值都落在明度轴上。
  const sel = await tokenColors(page, ["--sel", "--sel-text"]);
  expect(sel["--sel"]).toBe("rgb(185, 185, 185)");
  expect(sel["--sel-text"]).toBe("rgb(0, 0, 0)");
});

test("规则⑤：浅底区块翻转为白底黑框（代码块 / frontmatter）", async ({ page }) => {
  await openEink(page);
  // M288 起代码块的底色（含这一档的白底黑框）由容器的负 z-index 伪元素承担——容器自己的
  // `background` 会让位（它是 in-flow 背景，会盖住 drawSelection 的负 z-index 选区层）。
  // 「浅底区块翻成白底黑框」这条口径不变，只是读取得从容器换到它的底板伪元素上。
  const code = await page.locator(".cm-lp-codeblock-scroll").evaluate((el) => {
    const style = getComputedStyle(el);
    const base = getComputedStyle(el, "::before");
    return {
      background: base.backgroundColor,
      width: style.borderTopWidth,
      color: style.borderTopColor,
      band: getComputedStyle(el, "::after").backgroundColor,
    };
  });
  expect(code.background, "规则⑤：代码块底板 = 白底").toBe("rgb(255, 255, 255)");
  expect(code.band, "规则⑤：只有底板翻转，行区带仍是 --code-bg 的灰").toBe("rgb(240, 240, 240)");
  expect(code.width).toBe("1px");
  expect(code.color).toBe("rgb(0, 0, 0)");
  const fm = await page.locator(".cm-lp-frontmatter").evaluate((el) => {
    const style = getComputedStyle(el);
    return { background: style.backgroundColor, width: style.borderTopWidth, color: style.borderTopColor };
  });
  expect(fm.background).toBe("rgb(255, 255, 255)");
  expect(fm.width).toBe("1px");
  expect(fm.color).toBe("rgb(0, 0, 0)");
});

test("规则⑤（折行档）：eink 代码块折行时黑框改挂 slot，行区带仍为 --code-bg", async ({ page }) => {
  // M295：规则⑤ 原先只挂在横滚容器上，而 `editor.code_block_wrap: true` 下按既有口径不装容器
  // ⇒ 折行档的 eink 代码块是一块无框的 `--code-bg` 灰带（M294 的 finding，两张对照图
  // test-results/m294/m294-probe-{nowrap,wrap}-eink.png）。修法按 M294 的归位口径把**框**补在
  // slot 上（白底半边在本档不可表达：slot 盒与行盒并集重合、两层无从分开，理由见
  // src/style.css 的 eink 折行档那条）。
  await openEinkWrapped(page);
  // 前提防空转：折行档 MUST 真的没有横滚容器（没有它，本用例断的就是另一条路径）。
  await expect(page.locator(".cm-lp-codeblock-scroll"), "折行档 MUST NOT 出现横滚容器").toHaveCount(0);

  const wrap = await page.locator(".cm-lp-codeblock-slot").evaluate((el) => {
    const style = getComputedStyle(el);
    return {
      band: getComputedStyle(el, "::before").backgroundColor,
      width: style.borderTopWidth,
      color: style.borderTopColor,
      radius: style.borderTopLeftRadius,
      box: el.getBoundingClientRect().toJSON(),
      lines: [...el.querySelectorAll(".cm-line.cm-lp-codeblock-line")].map((l) => l.getBoundingClientRect().toJSON()),
    };
  });
  // 计算色 == token（两层判据的第一层）。
  const tokens = await tokenColors(page, ["--code-bg", "--border"]);
  expect(wrap.width, "规则⑤（折行档）：1px 黑框").toBe("1px");
  expect(wrap.color, "规则⑤（折行档）：框色 = --border（本档 = 纯黑）").toBe(tokens["--border"]);
  expect(wrap.radius, "规则⑤（折行档）：与容器档同形 r8").toBe("8px");
  // 行区带 MUST NOT 被这次补框顺手改白：M294 的两条 MUST NOT 之一（`--code-bg` 在本档另有
  // 承载者，行区带就是其中之一），也保住 m288 的「块底色 MUST 与块外正文可辨」不变量。
  expect(wrap.band, "规则⑤（折行档）：行区带仍是 --code-bg 的灰").toBe(tokens["--code-bg"]);
  expect(wrap.band).toBe("rgb(240, 240, 240)");

  // 探测色跟随（第二层）：从截图里逐点读——框那一列 MUST 读到框色、框内那一列 MUST 读到灰带。
  const x = Math.round(wrap.box.x);
  const line = wrap.lines[wrap.lines.length - 1];
  const y = Math.round(line.y + line.height / 2);
  const readRow = async () => {
    const img = decodeScreenshot((await page.screenshot()).toString("base64"));
    const out: string[] = [];
    for (let dx = -1; dx <= 3; dx++) {
      const c = dominantColor(img, x + dx, y, 1);
      out.push(c ? formatColor(c) : "?");
    }
    img.close();
    return out;
  };
  const row = await readRow();
  console.log(`M295 折行档像素行 x=${x}±(1..3) y=${y}：${row.join(" ")}`);
  expect(row, "折行档：框那一列 MUST 读到框色 #000000").toContain("#000000");
  expect(row, "折行档：框内一列 MUST 读到 --code-bg 灰带（行底色在 slot 在场时让位）").toContain("#f0f0f0");

  // 区分度自证（REVIEW.md 「断言等价于子串」条）：把框按回修前形态（无框）后，框那条 MUST 判红。
  await page.addStyleTag({
    content: ':root[data-theme="eink"] .cm-lp-codeblock-slot:not(:has(> .cm-lp-codeblock-scroll)) { border: 0 !important; }',
  });
  const rowBefore = await readRow();
  console.log(`M295 折行档·修前形态像素行：${rowBefore.join(" ")}`);
  expect(rowBefore, "修前形态：框那一列 MUST NOT 读到框色（本用例因此有区分度）").not.toContain("#000000");
});

test("规则⑥：chip 描边化（fm status 底色退场、实心黑框）", async ({ page }) => {
  await openEink(page);
  const chip = await page.locator(".cm-lp-fm-status").first().evaluate((el) => {
    const style = getComputedStyle(el);
    return { background: style.backgroundColor, width: style.borderTopWidth, color: style.borderTopColor };
  });
  expect(chip.background).toBe("rgba(0, 0, 0, 0)");
  expect(chip.width).toBe("1px");
  expect(chip.color).toBe("rgb(0, 0, 0)");
});

test("规则⑦：阴影全退场（两档 token 均为 none，且没有别的投影）", async ({ page }) => {
  await openEink(page);
  const shadows = await page.evaluate(() => {
    const root = getComputedStyle(document.documentElement);
    return {
      pop: root.getPropertyValue("--shadow-pop").trim(),
      raise: root.getPropertyValue("--shadow-raise").trim(),
      tab: getComputedStyle(document.querySelector(".tab.is-active")!).boxShadow,
    };
  });
  expect(shadows.pop).toBe("none");
  expect(shadows.raise).toBe("none");
  expect(shadows.tab).toBe("none");
});

test("规则⑧：强调档改由线宽承担（eink 1.4px 边框 + 不占布局的 focus 描边）", async ({ page }) => {
  await openEink(page);
  // **判声明不判计算值**：chromium 在 deviceScaleFactor=1（本套件与 CI runner 的口径）下把
  // 亚像素 border-width 向下取整到整数设备像素——实测 1.2 / 1.4 / 1.6 / 1.8px 全部计算为 1px
  // （2.4px → 2px）。也就是说 1.4px 与 1px 在这个环境下**不可区分**，拿计算值判会让这条规则
  // 既无法验证也无法反证。CSSOM 同源可读，因此判据是「eink 作用域里存在该线宽声明」，
  // 并配一条「阴影不存在」的下半条（强调靠线宽而非投影）。
  //
  // 1.6px 那一档（composer focus / reason focus / 下划线输入框 focus）改为**不占布局的
  // box-shadow 描边**：状态切换改 border-width 会在 WebKit DPR2 下取整成 1.5px 并移动布局
  // （fix-eink-focus-shift-dec16）。1.4px 的静态边框（active tab 等）不动。
  const hits = await einkBorderWidthDeclarations(page, ["1.4px"]);
  expect(hits.some((text) => text.includes("1.4px")), `1.4px 声明：${hits.join(" | ") || "未命中"}`).toBe(true);
  const focusRing = await page.evaluate(() => {
    const box = document.createElement("div");
    box.className = "lumir-hp-composer-box";
    const child = document.createElement("button");
    child.textContent = "focus";
    box.append(child);
    document.body.append(box);
    child.focus();
    const cs = getComputedStyle(box);
    const out = { shadow: cs.boxShadow, borderWidth: cs.borderTopWidth };
    box.remove();
    return out;
  });
  expect(focusRing.borderWidth, "focus 前后边框宽度不变（1px）").toBe("1px");
  expect(focusRing.shadow, "focus 的强调档用非布局描边表达（≈1.6px 观感）").toContain("0.6px");
  const shadow = await page.locator(".tab.is-active").evaluate((el) => getComputedStyle(el).boxShadow);
  expect(shadow, "静态强调不能靠投影（规则⑦）").toBe("none");
  // 反证：light 主题下没有这两条声明（否则「有声明」这条判据在任何主题下都恒真）
  const lightHits = await page.evaluate(() => {
    const hits: string[] = [];
    for (const sheet of [...document.styleSheets]) {
      for (const rule of [...(sheet.cssRules ?? [])]) {
        const text = rule.cssText ?? "";
        if (text.includes("1.4px") || text.includes("1.6px")) hits.push(text.slice(0, 80));
      }
    }
    return hits;
  });
  expect(lightHits.every((text) => text.includes('data-theme="eink"')), `非 eink 的亚像素线宽：${lightHits.join(" | ")}`).toBe(true);
});

test("规则⑨：wikilink 药丸降级为下划线（底色退场、线型标识）", async ({ page }) => {
  await openEink(page);
  const link = await page.locator(".cm-lp-wikilink-resolved").first().evaluate((el) => {
    const style = getComputedStyle(el);
    return {
      background: style.backgroundColor,
      decoration: style.textDecorationLine,
      color: style.color,
    };
  });
  expect(link.background).toBe("rgba(0, 0, 0, 0)");
  expect(link.decoration).toContain("underline");
  expect(link.color).toBe("rgb(0, 0, 0)");
});