import { expect, test, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { OPENERS, boot, focusEditor } from "./popup-nav-openers";
// Guards: openspec:ui-design-system/列表游标行的统一视觉与单一来源
// Guards: openspec:ui-design-system/可聚焦控件的输入来源感知焦点框

// change unify-selection-focus-style-dec16。新 spec（不并入 popup-nav-matrix：那份只读可访问性面，
// 本文件读计算样式，两类判据分开）。开场函数复用 popup-nav-openers.ts（同一份「怎么打开浮层」）。
// 判据只读 getComputedStyle 与焦点 / aria，不读实现类名；期望值由探针元素现场解析 token，
// 不写死色值。两个引擎各跑一次（playwright.config.ts 的 webkit-realua 登记）。

/** 当前游标行：aria-selected → aria-activedescendant → 浮层内持焦项（与 popup-nav-matrix 同序）。 */
async function cursorStyle(page: Page, root: string, items: string) {
  return page.evaluate(({ root, items }) => {
    const els = Array.from(document.querySelectorAll<HTMLElement>(items)).filter((el) => el.closest(root));
    let row = els.find((el) => el.getAttribute("aria-selected") === "true") ?? null;
    if (!row) {
      for (const holder of Array.from(document.querySelectorAll(root + " [aria-activedescendant], " + root + "[aria-activedescendant], .cm-content[aria-activedescendant]"))) {
        const id = holder.getAttribute("aria-activedescendant");
        const hit = id ? els.find((el) => el.id === id) : undefined;
        if (hit) row = hit;
      }
    }
    if (!row) {
      const a = document.activeElement;
      row = els.find((el) => el === a) ?? null;
    }
    if (!row) return null;
    const cs = getComputedStyle(row);
    // 期望值探针：与游标行同一主题作用域（挂在 body 上），token 现场解析。
    const probe = document.createElement("div");
    probe.style.cssText = "position:fixed;left:-9999px;top:0;width:4px;height:4px;background:var(--sel);color:" + cs.color + ";box-shadow:inset 0 0 0 1px currentColor";
    document.body.append(probe);
    const p = getComputedStyle(probe);
    const sel = p.backgroundColor;
    const ring = p.boxShadow;
    probe.style.cssText = "position:fixed;left:-9999px;color:var(--sel-text)";
    const selText = getComputedStyle(probe).color;
    probe.style.cssText = "position:fixed;left:-9999px;background:var(--danger-tint)";
    const dangerTint = getComputedStyle(probe).backgroundColor;
    probe.remove();
    // 行内带文字的后代（eink 前景要覆盖行内各自写了颜色的次级元素）。
    const textColors = Array.from(row.querySelectorAll<HTMLElement>("*"))
      .filter((el) => Array.from(el.childNodes).some((n) => n.nodeType === 3 && (n.textContent ?? "").trim() !== ""))
      .map((el) => getComputedStyle(el).color);
    return {
      text: (row.textContent ?? "").trim(),
      bg: cs.backgroundColor, shadow: cs.boxShadow, color: cs.color, outlineStyle: cs.outlineStyle,
      sel, ring, selText, dangerTint, textColors,
    };
  }, { root, items });
}

const CURSOR_SURFACES = ["toc", "quick-open", "vault-switcher", "tree-menu", "tab-menu", "link-suggest", "bindings-panel", "harness-sess-pop", "harness-sel-pop", "harness-perm-pop"] as const;

async function openAndMove(page: Page, name: (typeof CURSOR_SURFACES)[number]) {
  const o = OPENERS[name];
  await o.prepare(page);
  await o.open(page);
  // 指针移开：悬停与游标的关系不归本条（只判游标视觉），读数时指针不得停在任何行上。
  await page.mouse.move(1, 1);
  await page.keyboard.press("ArrowDown");
  return o;
}

for (const theme of ["light", "eink"] as const) {
  test.describe(`列表游标行（${theme}）`, () => {
    for (const name of CURSOR_SURFACES) {
      test(`${name}：游标行 = --sel 底 + inset 1px currentColor 内描边，无默认焦点框`, async ({ page }) => {
        const o = await openAndMove(page, name);
        if (theme === "eink") await page.evaluate(() => document.documentElement.setAttribute("data-theme", "eink"));
        await expect.poll(() => cursorStyle(page, o.root, o.items!)).not.toBeNull();
        // 行底色带 background 过渡（--dur-ui）：等过渡落定再读。
        await expect.poll(async () => { const v = await cursorStyle(page, o.root, o.items!); return v && v.bg === v.sel; }, { timeout: 3000 }).toBe(true).catch(() => {});
        const s = (await cursorStyle(page, o.root, o.items!))!;
        expect(s.bg, `${name} 底色`).toBe(s.sel);
        expect(s.shadow, `${name} 内描边`).toBe(s.ring);
        expect(s.outlineStyle, `${name} 不叠默认焦点框`).toBe("none");
        if (theme === "eink") {
          expect(s.color, `${name} eink 前景`).toBe(s.selText);
          // 权限项的释义行（text-3）不在 design 列出的前景清单内，只判行本身。
          // 行内次级元素的前景只在 design 列出的面上要求（vault 行子元素、会话行时间读数）。
          if (name === "vault-switcher" || name === "harness-sess-pop") for (const c of s.textColors) expect(c, `${name} eink 行内文字前景`).toBe(s.selText);
        }
      });
    }
    test("tree-menu：破坏性项游标行保留 --danger-tint 底色，描边同源", async ({ page }) => {
      const o = await openAndMove(page, "tree-menu");
      if (theme === "eink") await page.evaluate(() => document.documentElement.setAttribute("data-theme", "eink"));
      let s = await cursorStyle(page, o.root, o.items!);
      for (let i = 0; i < 20 && !/废纸篓|Trash/.test(s?.text ?? ""); i++) {
        await page.keyboard.press("ArrowDown");
        s = await cursorStyle(page, o.root, o.items!);
      }
      expect(s?.text).toMatch(/废纸篓|Trash/);
      expect(s!.bg).toBe(s!.dangerTint);
      expect(s!.shadow).toBe(s!.ring);
      if (theme === "eink") expect(s!.color).toBe(s!.selText);
    });
  });
}

test("模型选择浮层：游标落在当前项上时游标底色胜出、当前项勾选保留", async ({ page }) => {
  const o = OPENERS["harness-sel-pop"];
  await o.prepare(page);
  await o.open(page);
  await page.mouse.move(1, 1);
  // 打开即持焦当前项（aria-checked=true）；等 background 过渡落定。
  await expect.poll(() => page.evaluate(() => {
    const p = document.createElement("div");
    p.style.cssText = "position:fixed;left:-9999px;background:var(--sel)";
    document.body.append(p);
    const sel = getComputedStyle(p).backgroundColor;
    p.remove();
    return getComputedStyle(document.activeElement!).backgroundColor === sel;
  }), { timeout: 3000 }).toBe(true);
  const s = await page.evaluate(() => {
    const a = document.activeElement as HTMLElement;
    const cs = getComputedStyle(a);
    const probe = document.createElement("div");
    probe.style.cssText = "position:fixed;left:-9999px;background:var(--sel)";
    document.body.append(probe);
    const sel = getComputedStyle(probe).backgroundColor;
    probe.remove();
    return { checked: a.getAttribute("aria-checked"), bg: cs.backgroundColor, sel, mark: (a.textContent ?? "").includes("✓") || a.querySelector("svg") !== null };
  });
  expect(s.checked).toBe("true");
  expect(s.bg).toBe(s.sel);
  expect(s.mark).toBe(true);
});

// ── 输入来源感知焦点框 ──────────────────────────────────────

async function outlineOf(page: Page, selector: string) {
  return page.evaluate((sel) => {
    const el = document.querySelector<HTMLElement>(sel)!;
    const cs = getComputedStyle(el);
    return {
      focused: document.activeElement === el,
      style: cs.outlineStyle, width: cs.outlineWidth, color: cs.outlineColor, offset: cs.outlineOffset, textColor: cs.color,
      source: document.documentElement.getAttribute("data-input-source"),
    };
  }, selector);
}

const SESSION = ".lumir-hp-session";

test("鼠标点开并鼠标关闭会话浮层：会话名钮无焦点框（含焦点被程序化交还到它的分支）", async ({ page }) => {
  await OPENERS["harness-sess-pop"].prepare(page);
  await page.locator(SESSION).click();
  await page.locator(".lumir-hp-sesspop").waitFor({ state: "visible" });
  await page.locator(SESSION).click();
  await expect(page.locator(".lumir-hp-sesspop")).toBeHidden();
  // 鼠标收起走 setSessPop(false)，不交还焦点；焦点归属随引擎：chromium 点按钮即聚焦它，WebKit（macOS 惯例）
  // 点按钮不聚焦。焦点不在钮上时这里手动 focus()——覆盖「被程序化交还」的分支（closeSessPop 同一动作，
  // 指针来源之后的程序化聚焦），判它也不画框；关闭路径不在本 change 改动面内。
  await page.locator(SESSION).evaluate((el) => { if (document.activeElement !== el) (el as HTMLElement).focus(); });
  const o = await outlineOf(page, SESSION);
  expect(o.focused).toBe(true);
  expect(o.source).toBe("pointer");
  expect(o.style).toBe("none");
});

test("键盘打开会话浮层后 Esc 关闭：会话名钮 1px solid currentColor、offset 1px；游标行不叠框", async ({ page }) => {
  await OPENERS["harness-sess-pop"].prepare(page);
  await page.keyboard.press("Meta+Shift+KeyH");
  const row = page.locator(".lumir-hp-sesspop-history").first();
  await expect(row).toBeFocused();
  expect(await row.evaluate((el) => getComputedStyle(el).outlineStyle)).toBe("none");
  await page.keyboard.press("Escape");
  await expect(page.locator(".lumir-hp-sesspop")).toBeHidden();
  const o = await outlineOf(page, SESSION);
  expect(o.focused).toBe(true);
  expect(o.source).toBe("keyboard");
  expect(o.style).toBe("solid");
  expect(o.width).toBe("1px");
  expect(o.color).toBe(o.textColor);
  expect(o.offset).toBe("1px");
});

test("来源切换：键盘聚焦 → pointerdown → Tab 重新键盘聚焦，焦点框随之出现 / 消失 / 恢复", async ({ page }) => {
  await OPENERS["harness-sess-pop"].prepare(page);
  await page.keyboard.press("Meta+Shift+KeyH");
  await page.keyboard.press("Escape");
  let o = await outlineOf(page, SESSION);
  expect([o.focused, o.style, o.width]).toEqual([true, "solid", "1px"]);
  // 指针按下（不在会话名钮上抬起 = 不触发 click），随后程序化交还焦点。
  const box = (await page.locator(SESSION).boundingBox())!;
  await page.mouse.move(box.x + 4, box.y + 4);
  await page.mouse.down();
  await page.mouse.move(1, 1);
  await page.mouse.up();
  await page.locator(SESSION).evaluate((el) => (el as HTMLElement).focus());
  o = await outlineOf(page, SESSION);
  expect([o.focused, o.source, o.style]).toEqual([true, "pointer", "none"]);
  await page.keyboard.press("Tab");
  await page.keyboard.press("Shift+Tab");
  o = await outlineOf(page, SESSION);
  expect([o.focused, o.source, o.style, o.width, o.offset]).toEqual([true, "keyboard", "solid", "1px", "1px"]);
  expect(o.color).toBe(o.textColor);
});

test("启动初始态：未发生输入前 data-input-source = pointer，程序聚焦按钮无焦点框", async ({ page }) => {
  await boot(page);
  const o = await page.evaluate(() => {
    const b = document.querySelector<HTMLElement>(".ft-vault, button")!;
    b.focus();
    return { source: document.documentElement.getAttribute("data-input-source"), style: getComputedStyle(b).outlineStyle };
  });
  // boot() 里有一次 ft-row 点击（pointer），初始值与它同为 pointer；初始值本身由单测钉住。
  expect(o.source).toBe("pointer");
  expect(o.style).toBe("none");
});

// ── 4 个样式文件的自定 :focus-visible 全量扫描（design §4.2 清单） ─────────────

const CSS_FILES = ["style.css", "harness-panel.css", "settings-panel.css", "workspace-tips.css"];
const srcDir = fileURLToPath(new URL("../../../src/", import.meta.url));

/** 排除面（文本输入类与编辑器正文）：选择器 → 真实元素形态（标签 / 是否在编辑器正文内）。 */
const EXCLUDED: Record<string, { tag: string; type?: string; inEditor?: boolean }> = {
  '.content-width-range-row input[type="range"]:focus-visible': { tag: "input", type: "range" },
  ".cm-lp-block-scroll:focus-visible": { tag: "div", inEditor: true },
  ".cm-lp-table-scroll:focus-visible": { tag: "div", inEditor: true },
  ".lumir-set-input:focus-visible": { tag: "input" },
  ".lumir-set-select:focus-visible": { tag: "select" },
  ':root[data-theme="eink"] .lumir-set-input:focus-visible': { tag: "input" },
  ':root[data-theme="eink"] .lumir-set-select:focus-visible': { tag: "select" },
  ".lumir-set-range:focus-visible": { tag: "input", type: "range" },
  ".lumir-set-naming-select:focus-visible": { tag: "select" },
  ':root[data-theme="eink"] .lumir-set-naming-select:focus-visible': { tag: "select" },
  ".lumir-set-mi:focus-visible": { tag: "input" },
};
/** 只做显形 / 提色、不写 outline 的选择器（不是焦点框，非 outline 声明两态不变）。 */
const DISPLAY_ONLY = [
  ".sidebar-divider:focus-visible::before",
  ".lumir-block-trigger:focus-visible",
  ':root[data-theme="eink"] .lumir-block-trigger:focus-visible',
  ".lumir-table-fs-wrap-trigger:focus-visible + .lumir-table-fs-tip",
  ".lumir-hp-copy:focus-visible",
  ".lumir-hp-withdraw:focus-visible",
];

interface ScanEntry { selector: string; file: string; props: string[]; important: boolean }

function scan(): ScanEntry[] {
  const out: ScanEntry[] = [];
  for (const file of CSS_FILES) {
    const css = readFileSync(srcDir + file, "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
    const re = /([^{}]+)\{([^{}]*)\}/g;
    for (let m; (m = re.exec(css)); ) {
      const head = m[1].trim();
      if (!head.includes(":focus-visible") || head.startsWith("@")) continue;
      // 本 change 自己的全局规则（输入来源门控）不是组件自定样式，不进扫描面。
      if (/^(:where\()?:root\[data-input-source/.test(head)) continue;
      const decls = m[2].split(";").map((d) => d.trim()).filter(Boolean);
      const props = decls.map((d) => d.slice(0, d.indexOf(":")).trim());
      const important = decls.some((d) => /!\s*important/i.test(d));
      for (const selector of head.split(/,(?![^(]*\))/).map((s) => s.trim().replace(/\s+/g, " ")).filter(Boolean)) {
        if (selector.includes(":focus-visible")) out.push({ selector, file, props, important });
      }
    }
  }
  return out;
}

test("自定 :focus-visible 静态扫描：54 个选择器 = 37 压制 + 11 排除 + 6 显形；!important 为 0", () => {
  const entries = scan();
  expect(entries.filter((e) => e.important).map((e) => e.selector), "新增 !important 会压不住 pointer 全局压制（design §4.2 例外处理）").toEqual([]);
  const excluded = entries.filter((e) => e.selector in EXCLUDED);
  const display = entries.filter((e) => DISPLAY_ONLY.includes(e.selector));
  const suppressed = entries.filter((e) => !(e.selector in EXCLUDED) && !DISPLAY_ONLY.includes(e.selector));
  expect(excluded.map((e) => e.selector).sort()).toEqual(Object.keys(EXCLUDED).sort());
  expect(display.map((e) => e.selector).sort()).toEqual([...DISPLAY_ONLY].sort());
  for (const e of display) expect(e.props.some((p) => p.startsWith("outline")), e.selector).toBe(false);
  // 未归类的规则 = 有 outline 的压制面；不写 outline 又没登记显形的新规则判红（须先归类）。
  for (const e of suppressed) expect(e.props.some((p) => p.startsWith("outline")), `${e.selector} 未归类`).toBe(true);
  expect(entries.length).toBe(54);
  expect(suppressed.length).toBe(37);
});

/** 按选择器造一个匹配它的元素（后代链逐级嵌套），返回目标元素的 data 标记。 */
async function synth(page: Page, selector: string, shape?: { tag: string; type?: string; inEditor?: boolean }) {
  return page.evaluate(({ selector, shape }) => {
    let target = selector.split(":focus-visible")[0].trim();
    const eink = target.startsWith(':root[data-theme="eink"]');
    if (eink) target = target.replace(':root[data-theme="eink"]', "").trim();
    const host = document.createElement("div");
    host.setAttribute("data-fv-host", "");
    host.style.cssText = "position:fixed;left:0;top:0;z-index:99999";
    let parent: HTMLElement = host;
    if (shape?.inEditor) {
      const cm = document.createElement("div");
      cm.className = "cm-content";
      parent.append(cm);
      parent = cm;
    }
    const compounds = target.split(" ").filter(Boolean);
    let el: HTMLElement = host;
    compounds.forEach((c, i) => {
      const last = i === compounds.length - 1;
      const tagM = /^[a-z]+/.exec(c);
      const tag = last ? (shape?.tag ?? tagM?.[0] ?? "button") : (tagM?.[0] ?? "div");
      el = document.createElement(tag);
      for (const cls of c.match(/\.[\w-]+/g) ?? []) el.classList.add(cls.slice(1));
      for (const a of c.matchAll(/\[([\w-]+)(?:="([^"]*)")?\]/g)) el.setAttribute(a[1], a[2] ?? "");
      if (last) {
        if (shape?.type) el.setAttribute("type", shape.type);
        if (tag === "div" || tag === "span") el.tabIndex = 0;
        if (tag === "a" && !el.hasAttribute("href")) el.setAttribute("href", "#");
        if (tag === "button" || tag === "a" || tag === "div") el.textContent = "x";
        el.setAttribute("data-fv-target", "");
      }
      parent.append(el);
      parent = el;
    });
    document.body.append(host);
    // 平时隐藏、只在 hover / 键盘焦点时显形的钮（如 .lumir-block-trigger）不可聚焦：内联显形后才有
    // :focus-visible 输入；visibility 因此不进它的对照读数（其余非 outline 声明照比）。
    if (getComputedStyle(el).visibility === "hidden") { el.style.transition = "none"; el.style.visibility = "visible"; }
    return { eink };
  }, { selector, shape });
}

/** 以给定来源聚焦目标并读焦点框；mode = raw 时去掉来源属性（= 组件自定原值）。
 *  聚焦一律走真实 Tab（从紧邻目标之前的哨兵钮出发）：两个引擎都因此把目标判成 :focus-visible；
 *  pointer 态再派发一个合成 pointerdown——只经追踪器改来源、不改引擎启发式，即「引擎误报
 *  :focus-visible 而来源是指针」的现场（WKWebView 程序化交还焦点的同型）。 */
async function focusRead(page: Page, mode: "keyboard" | "pointer" | "raw") {
  await page.evaluate(() => {
    const el = document.querySelector<HTMLElement>("[data-fv-target]")!;
    let s = document.querySelector<HTMLElement>("[data-fv-sentinel]");
    if (!s) { s = document.createElement("button"); s.setAttribute("data-fv-sentinel", ""); s.textContent = "s"; el.before(s); }
    s.focus();
  });
  await page.keyboard.press("Tab");
  return page.evaluate((mode) => {
    const el = document.querySelector<HTMLElement>("[data-fv-target]")!;
    if (mode === "pointer") window.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    const saved = document.documentElement.getAttribute("data-input-source");
    if (mode === "raw") document.documentElement.removeAttribute("data-input-source");
    const cs = getComputedStyle(el);
    const read = {
      fv: document.activeElement === el && el.matches(":focus-visible"), source: document.documentElement.getAttribute("data-input-source"),
      outline: [cs.outlineStyle, cs.outlineWidth, cs.outlineColor, cs.outlineOffset].join(" "),
      other: [cs.opacity, cs.visibility, cs.color, cs.backgroundColor, cs.transitionDelay, getComputedStyle(el, "::before").opacity, el.nextElementSibling ? getComputedStyle(el.nextElementSibling).display : ""].join("|"),
    };
    if (mode === "raw" && saved !== null) document.documentElement.setAttribute("data-input-source", saved);
    return read;
  }, mode);
}

test("自定 :focus-visible 逐条计算核对：压制面 pointer 为 none、keyboard 原值；排除面两态原值；显形面非 outline 声明不变", async ({ page }) => {
  test.setTimeout(120_000);
  await boot(page);
  await focusEditor(page);
  const failures: string[] = [];
  for (const e of scan()) {
    const shape = EXCLUDED[e.selector];
    const display = DISPLAY_ONLY.includes(e.selector);
    const { eink } = await synth(page, e.selector, shape);
    await page.evaluate((eink) => (eink ? document.documentElement.setAttribute("data-theme", "eink") : document.documentElement.removeAttribute("data-theme")), eink);
    if (display && e.selector.includes("+ .lumir-table-fs-tip")) {
      await page.evaluate(() => { const t = document.querySelector("[data-fv-target]")!; const tip = document.createElement("div"); tip.className = "lumir-table-fs-tip"; t.after(tip); });
    }
    const raw = await focusRead(page, "raw");
    const kb = await focusRead(page, "keyboard");
    const pt = await focusRead(page, "pointer");
    const tag = `${e.file} ${e.selector}`;
    if (!raw.fv || !kb.fv || !pt.fv) failures.push(`${tag}: :focus-visible 未命中（判据无输入）raw=${raw.fv} kb=${kb.fv} pt=${pt.fv}`);
    if (kb.source !== "keyboard" || pt.source !== "pointer") failures.push(`${tag}: 来源未记录 kb=${kb.source} pt=${pt.source}`);
    if (shape) {
      if (kb.outline !== raw.outline || pt.outline !== raw.outline) failures.push(`${tag}: 排除面被改写 raw=${raw.outline} kb=${kb.outline} pt=${pt.outline}`);
    } else if (display) {
      if (kb.other !== raw.other || pt.other !== raw.other) failures.push(`${tag}: 显形声明被改写 raw=${raw.other} kb=${kb.other} pt=${pt.other}`);
    } else {
      // 自定值本身是 outline: none 时（如 .lumir-link-menu-item）offset 不可见，只比样式。
      const kbSame = raw.outline.startsWith("none ") ? kb.outline.startsWith("none ") : kb.outline === raw.outline;
      if (!kbSame) failures.push(`${tag}: keyboard 未保持原值 raw=${raw.outline} kb=${kb.outline}`);
      if (!pt.outline.startsWith("none ")) failures.push(`${tag}: pointer 未压制 pt=${pt.outline}`);
      if (kb.other !== pt.other && !e.selector.includes("jumpbottom")) failures.push(`${tag}: pointer 压制波及非 outline 声明`);
    }
    await page.evaluate(() => document.querySelector("[data-fv-host]")?.remove());
  }
  expect(failures).toEqual([]);
});

test("范围边界：文本输入类与编辑器正文两态焦点样式不变；未自定按钮 keyboard 为 1px currentColor", async ({ page }) => {
  await boot(page);
  await focusEditor(page);
  const failures: string[] = [];
  for (const [sel, shape] of [
    ["input.fv-probe", { tag: "input" }],
    ["textarea.fv-probe", { tag: "textarea" }],
    ["select.fv-probe", { tag: "select" }],
    ["div.fv-probe[contenteditable]", { tag: "div" }],
    ["button.fv-probe", { tag: "button", inEditor: true }],
  ] as const) {
    await synth(page, sel + ":focus-visible", shape);
    const raw = await focusRead(page, "raw");
    const kb = await focusRead(page, "keyboard");
    const pt = await focusRead(page, "pointer");
    if (kb.outline !== raw.outline || pt.outline !== raw.outline) failures.push(`${sel}: raw=${raw.outline} kb=${kb.outline} pt=${pt.outline}`);
    await page.evaluate(() => document.querySelector("[data-fv-host]")?.remove());
  }
  // 编辑器正文本体（.cm-content）：两态与无来源属性时相同。
  const cm = await page.evaluate(() => {
    const el = document.querySelector<HTMLElement>(".cm-content")!;
    const read = () => { const cs = getComputedStyle(el); return [cs.outlineStyle, cs.outlineWidth, cs.outlineColor].join(" "); };
    const root = document.documentElement;
    root.setAttribute("data-input-source", "keyboard"); const kb = read();
    root.setAttribute("data-input-source", "pointer"); const pt = read();
    root.removeAttribute("data-input-source"); const raw = read();
    return { kb, pt, raw };
  });
  if (cm.kb !== cm.raw || cm.pt !== cm.raw) failures.push(`.cm-content: ${JSON.stringify(cm)}`);
  // 未自定样式的按钮：keyboard 兜底 1px solid currentColor + offset 1px。
  await synth(page, "button.fv-plain:focus-visible");
  const kb = await focusRead(page, "keyboard");
  const color = await page.locator("[data-fv-target]").evaluate((el) => getComputedStyle(el).color);
  if (kb.outline !== `solid 1px ${color} 1px`) failures.push(`未自定按钮 keyboard: ${kb.outline}`);
  const pt = await focusRead(page, "pointer");
  if (!pt.outline.startsWith("none ")) failures.push(`未自定按钮 pointer: ${pt.outline}`);
  expect(failures).toEqual([]);
});

test("持焦容器（tabindex=-1 的程序化焦点目标）经键盘操作后聚焦：不画焦点框", async ({ page }) => {
  await boot(page);
  await focusEditor(page);
  await page.evaluate(() => {
    const box = document.createElement("div");
    box.setAttribute("data-fv-box", "");
    box.tabIndex = -1;
    box.textContent = "container";
    box.style.cssText = "position:fixed;left:0;top:0;width:80px;height:40px;z-index:99999";
    document.body.append(box);
  });
  // 修饰键单按不改来源（input-source.ts），用一个普通键记 keyboard。
  await page.keyboard.press("KeyZ");
  const o = await page.evaluate(() => {
    const box = document.querySelector<HTMLElement>("[data-fv-box]")!;
    box.focus();
    return { focused: document.activeElement === box, source: document.documentElement.getAttribute("data-input-source"), style: getComputedStyle(box).outlineStyle };
  });
  expect(o.focused).toBe(true);
  expect(o.source).toBe("keyboard");
  expect(o.style).toBe("none");
});
