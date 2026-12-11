// M240 表格放大全屏查看（change table-fullscreen-view）：打开 / 四条关闭路径 / 不穿透 /
// 快照保真 / 降级表无入口 / 宽表滚动 / 静止态零足迹。对应 tasks.md 的 5.1–5.6 与 2.3。
//
// 判据纪律（REVIEW.md「断言等价于子串 / 读不到当成空」条）：
//   - 「遮罩可见」不靠 class 存在或 `hidden` 属性，靠**渲染几何**（快照盒宽高非零）与
//     **AX 锚点**（role=dialog + aria-label）两条一起钉：M178 的陷阱是「AX 文本可读 ≠ 元素可见」。
//   - 每条负向断言都配一条同场景正观测（降级表无遮罩 ↔ 正常表有遮罩；窄表不滚 ↔ 宽表滚）。
//   - 焦点归属一律读 `document.activeElement`，不靠假设；「关闭后焦点回编辑器」用**行为判据**
//     （⌃D 真删掉一个字符、⌘Z 复位），不用布尔口。
//
// 6.x 组（change align-snapshot-link-activation-dec11，ADR 0010 对齐链第 2 环）：快照里的链接与图片
// 可激活——内部链接先收遮罩再就地跟随、外链 / 资产弹链接菜单（遮罩不收）、图片单击放大、键盘
// 可达、「每个手形元素都有主动作」的普查。桩把 open_external_url / link_open_path /
// link_resolve_note 记账，断言「开的是哪个目标」而不唤起浏览器。
//
// 触发走 [keys] 配置绑定（D3 裁决：命令默认不绑键，用户经配置绑；表格 hover 触发钮是另一条
// 入口，单独一条用例覆盖）——与真机场景 40 同一条路径，两侧可逐条对照。

import { expect, test, type Locator, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { stubTauri, configApplied, openedPaths, openedUrls, noteResolves, type VaultFixture } from "./tauri-stub";
import { readDocument } from "./parity-checks";

const fixtureDir = new URL("../fixtures/table-fullscreen/", import.meta.url);
const SOURCE = readFileSync(new URL("scene.md", fixtureDir), "utf8");
const SVG = readFileSync(new URL("../fixtures/markdown-combo/sample.svg", import.meta.url), "utf8");
const DOC = "scene.md";

/** 触发键：本 change 的命令默认不绑键（D3），场景经 [keys] 绑一个空位组合。 */
const TRIGGER_KEY = "Cmd-j";
const TRIGGER_PRESS = "Meta+j";

type CmView = {
  state: { doc: { toString(): string; length: number }; selection: { main: { head: number; anchor: number } } };
  dispatch(spec: { selection?: { anchor: number } }): void;
  focus(): void;
  contentDOM: HTMLElement;
};

async function openDoc(page: Page, options: { theme?: "light" | "dark" | "eink" } = {}): Promise<void> {
  await stubTauri(page, {
    entries: [
      { path: DOC, kind: "file", size: SOURCE.length, mtime_ms: 0 },
      { path: "assets/sample.svg", kind: "file", size: SVG.length, mtime_ms: 0 },
    ],
    files: { [DOC]: SOURCE, "assets/sample.svg": SVG },
    config: { keys: { [TRIGGER_KEY]: "table.toggle-fullscreen" }, theme: options.theme ?? "light" },
  });
  await page.goto("/");
  await page.locator(`.ft-row[title="${DOC}"]`).click();
  // 三张表：正常表 + 宽表渲染为 grid，非矩形表整块回退（无 .cm-lp-table）。
  await expect(page.locator(".cm-lp-table")).toHaveCount(2);
  // [keys] 覆盖在 config_get 之后才挂上分发器（m132 的时序口径）：等它到位再按键。
  await configApplied(page);
  await expect(page.locator(".modeline-path")).toHaveText(DOC);
  await page.waitForTimeout(80);
}

/** 把 caret 放到 fixture 里第一处 `needle` 上（找不到即抛，防 fixture 改名后静默空跑）。 */
async function caretAt(page: Page, needle: string, offset = 0): Promise<number> {
  const pos = await page.evaluate(
    ({ needle, offset }) => {
      const el = document.querySelector(".cm-content") as unknown as { cmTile: { root: { view: CmView } } };
      const text = el.cmTile.root.view.state.doc.toString();
      const at = text.indexOf(needle);
      if (at < 0) throw new Error(`fixture 里找不到 ${needle}`);
      return at + offset;
    },
    { needle, offset },
  );
  await page.evaluate((p) => {
    const el = document.querySelector(".cm-content") as unknown as { cmTile: { root: { view: CmView } } };
    const view = el.cmTile.root.view;
    view.dispatch({ selection: { anchor: p } });
    view.focus();
  }, pos);
  return pos;
}

function caretHead(page: Page): Promise<number> {
  return page.evaluate(() => {
    const el = document.querySelector(".cm-content") as unknown as { cmTile: { root: { view: CmView } } };
    return el.cmTile.root.view.state.selection.main.head;
  });
}

const overlay = (page: Page): Locator => page.locator(".lumir-table-fs-overlay");
const trigger = (page: Page): Locator => page.locator(".lumir-table-fs-trigger").first();

/** 遮罩的渲染读数：节点数 / 可见性 / 读屏名 / 快照盒几何 / 壳的滚动读数。 */
function overlayReading(page: Page) {
  return page.evaluate(() => {
    const nodes = document.querySelectorAll(".lumir-table-fs-overlay");
    const el = nodes[0] as HTMLElement | undefined;
    const snapshot = el?.querySelector<HTMLElement>(".lumir-table-fs-snapshot") ?? null;
    const clone = snapshot?.firstElementChild as HTMLElement | null | undefined;
    const panel = el?.querySelector<HTMLElement>(".lumir-table-fs-panel") ?? null;
    const box = clone?.getBoundingClientRect();
    return {
      count: nodes.length,
      visible: el !== undefined && !el.hidden,
      role: el?.getAttribute("role") ?? null,
      ariaModal: el?.getAttribute("aria-modal") ?? null,
      label: el?.getAttribute("aria-label") ?? null,
      roleOfClone: clone?.getAttribute("role") ?? null,
      cloneWidth: box?.width ?? 0,
      cloneHeight: box?.height ?? 0,
      copyCount: snapshot?.children.length ?? 0,
      panelClientWidth: panel?.clientWidth ?? 0,
      panelScrollWidth: panel?.scrollWidth ?? 0,
      panelScrollLeft: panel?.scrollLeft ?? 0,
      panelScrollTop: panel?.scrollTop ?? 0,
      panelClientHeight: panel?.clientHeight ?? 0,
      panelScrollHeight: panel?.scrollHeight ?? 0,
      focusedInside: el !== undefined && el.contains(document.activeElement),
    };
  });
}

/** 表格可视盒（含与不含触发钮两态对比用）。 */
function tableBox(page: Page, index = 0) {
  return page.evaluate((i) => {
    const scroll = document.querySelectorAll(".cm-lp-table-scroll")[i] as HTMLElement;
    const slot = scroll.parentElement as HTMLElement;
    const rect = scroll.getBoundingClientRect();
    return { slotClass: slot.className, left: rect.left, top: rect.top, width: rect.width, height: rect.height };
  }, index);
}

test("5.1 打开：遮罩惰性建立、快照几何非零、读屏名在场、焦点在遮罩", async ({ page }) => {
  await openDoc(page);

  // 2.3 / spec「文档打开路径零新增」：未触发时 DOM 里没有遮罩节点。
  expect(await overlay(page).count()).toBe(0);

  await caretAt(page, "| 甲 |");
  await page.keyboard.press(TRIGGER_PRESS);

  const reading = await overlayReading(page);
  expect(reading.count).toBe(1);
  expect(reading.visible).toBe(true);
  expect(reading.role).toBe("dialog");
  expect(reading.ariaModal).toBe("true");
  // 读屏名复用表格容器既有的 `Markdown 表格 N`（同一来源，零新字面量）。
  expect(reading.label).toBe("Markdown 表格 1");
  expect(reading.roleOfClone).toBe("table");
  // 渲染几何非零 + 只装一份快照（AX 文本可读 ≠ 元素可见，两条一起钉）。
  expect(reading.cloneWidth).toBeGreaterThan(100);
  expect(reading.cloneHeight).toBeGreaterThan(10);
  expect(reading.copyCount).toBe(1);
  expect(reading.focusedInside).toBe(true);
});

test("5.1b 触发钮：hover 才出现（静止态不可见、不占位），点击打开遮罩", async ({ page }) => {
  await openDoc(page);
  const before = await tableBox(page);

  // 静止态：钮在 DOM 里（装饰层的结构事实），但不可见、不进读屏树、不改动几何。
  expect(await trigger(page).count()).toBe(1);
  expect(await trigger(page).evaluate((el) => getComputedStyle(el).visibility)).toBe("hidden");
  expect(await trigger(page).evaluate((el) => getComputedStyle(el).opacity)).toBe("0");
  const resting = await tableBox(page);
  expect(resting.width).toBeCloseTo(before.width, 1);
  expect(resting.height).toBeCloseTo(before.height, 1);

  // hover 表格可视盒即浮现；钮钉在容器坐标系（表格右上角内侧 6px）。
  await page.hover(".cm-lp-table-slot");
  await expect.poll(() => trigger(page).evaluate((el) => getComputedStyle(el).visibility)).toBe("visible");
  const placed = await page.evaluate(() => {
    const button = document.querySelector(".lumir-table-fs-trigger") as HTMLElement;
    const slot = button.closest(".cm-lp-table-slot") as HTMLElement;
    const b = button.getBoundingClientRect();
    const s = slot.getBoundingClientRect();
    return { right: s.right - b.right, top: b.top - s.top, width: b.width, height: b.height };
  });
  expect(placed.right).toBeCloseTo(6, 0);
  expect(placed.top).toBeCloseTo(6, 0);
  expect(placed.width).toBeCloseTo(26, 0);
  expect(placed.height).toBeCloseTo(24, 0);

  // 钮不参与布局：浮现前后表格盒子逐值不变（静止态零足迹的结构判据）。
  const hovering = await tableBox(page);
  expect(hovering.width).toBeCloseTo(resting.width, 1);
  expect(hovering.height).toBeCloseTo(resting.height, 1);

  // 鼠标入口：点钮打开遮罩（D3 双入口的第二条）。
  await page.mouse.move(0, 0); // 先把指针挪开，避免 hover 态影响后续读数
  await page.hover(".cm-lp-table-slot");
  await trigger(page).click();
  const reading = await overlayReading(page);
  expect(reading.visible).toBe(true);
  expect(reading.label).toBe("Markdown 表格 1");
});

test("M298 触发钮自身 hover：dark 档下钮被指到时叠一层 --hover（只在块上时没有）", async ({ page }) => {
  // Alex 2026-10-01：钮此前只有「出现时机」随块走，自己没有被指到的反馈。判据两条——指针只在块上
  // （钮刚浮现）时没有那一层；指针落到钮上时在不透底的壳上叠出 `--hover`。深色档的 `--hover` 是
  // 半透明白（与浅色档反向），单独跑一档免得只在浅色下验过。
  await openDoc(page, { theme: "dark" });
  const paint = () =>
    trigger(page).evaluate((el) => {
      const probe = (name: string) => {
        const d = document.createElement("div");
        d.style.background = `var(${name})`;
        document.body.appendChild(d);
        const out = getComputedStyle(d).backgroundColor;
        d.remove();
        return out;
      };
      const cs = getComputedStyle(el);
      return {
        image: cs.backgroundImage,
        bg: cs.backgroundColor,
        color: cs.color,
        previewBg: probe("--preview-bg"),
        hover: probe("--hover"),
        text: probe("--text"),
      };
    });

  await page.mouse.move(0, 0);
  await page.hover(".cm-lp-table-slot");
  await expect.poll(() => paint().then((r) => r.image)).toBe("none");
  const onBlock = await paint();
  expect(onBlock.bg, "壳 = --preview-bg（不透底）").toBe(onBlock.previewBg);
  expect(onBlock.color, "块上的 hover 已把图标提到 --text").toBe(onBlock.text);

  await page.hover(".lumir-table-fs-trigger");
  await expect.poll(() => paint().then((r) => r.image)).toContain("linear-gradient");
  const onButton = await paint();
  expect(onButton.bg, "反馈只是叠的一层：壳的底色逐值不变（不透底）").toBe(onBlock.bg);
  expect(onButton.color, "反馈层不动前景").toBe(onBlock.color);
  expect(onButton.image.replace(/\s+/g, ""), "叠的是 --hover 那一档，不是字面值").toContain(onButton.hover.replace(/\s+/g, ""));
});

test("5.6 宽表在遮罩内横向可滚；窄表不出现滚动条", async ({ page }) => {
  await openDoc(page);

  // 宽表（第二张）：caret 进表 → 打开 → 壳内横向可滚。
  await caretAt(page, "| Deep Work |", 3);
  await page.keyboard.press(TRIGGER_PRESS);
  const wide = await overlayReading(page);
  expect(wide.visible).toBe(true);
  expect(wide.label).toBe("Markdown 表格 2");
  expect(wide.panelScrollWidth).toBeGreaterThan(wide.panelClientWidth);
  await page.evaluate(() => {
    const panel = document.querySelector(".lumir-table-fs-panel") as HTMLElement;
    panel.scrollLeft = 400;
  });
  const scrolled = await overlayReading(page);
  expect(scrolled.panelScrollLeft).toBeGreaterThan(0);
  await page.keyboard.press("Escape");

  // 窄表（第一张）：不缩放也不产生滚动条。
  // 注意：本测试「宽表 → 窄表」不验证滚动原点不变量——窄表没有横向溢出，上一次宽表滚动的
  // scrollLeft 在重新打开时被钳到 0，读数恒 0 恰好掩盖「滚动位置跨表格残留」缺陷。
  // 滚动原点不变量由 5.6c（宽表 → 宽表）覆盖。
  await caretAt(page, "| 甲 |");
  await page.keyboard.press(TRIGGER_PRESS);
  const narrow = await overlayReading(page);
  expect(narrow.visible).toBe(true);
  expect(narrow.panelScrollWidth).toBeLessThanOrEqual(narrow.panelClientWidth + 1);
  // 快照按自然尺寸呈现（不被壳宽压缩）：克隆宽 >= 文档内 grid 的宽 - 1。
  const sourceWidth = await page.evaluate(() => document.querySelectorAll(".cm-lp-table")[0].getBoundingClientRect().width);
  expect(narrow.cloneWidth).toBeGreaterThanOrEqual(sourceWidth - 1);
});

test("5.6c 每次打开的初始滚动位置为原点（另一张 × 同一张，横纵两轴）", async ({ page }) => {
  // 两张同宽、各 80 行的宽表（合成 fixture，纵横都溢出）：滚到非原点关掉，再开（另一张 / 同一张），
  // 横向与纵向都必须回到原点。
  const wideRow = (marker: string) =>
    `| ${marker} | 单人、专注、认知负荷高的状态 | 需要持续注意力与深度思考才能推进 | 写设计稿、读论文、改架构这类整块工作 | 高，被打断两分钟约需十到十五分钟恢复 | 上午九点半到十二点之间 | 每日至少两块到三块 |`;
  const wideTable = (tag: string) => [
    `## 宽表 ${tag}`,
    "",
    "| 值 | 定义说明 | 判断标准 | 典型场景举例 | 恢复成本估计 | 建议时间段 | 备注说明 |",
    "| --- | --- | --- | --- | --- | --- | --- |",
    ...Array.from({ length: 80 }, (_, i) => wideRow(i === 0 ? `Deep Work ${tag}` : `Row ${tag} ${String(i).padStart(2, "0")}`)),
  ];
  const FIXTURE = ["# 滚动原点探针", "", ...wideTable("A"), "", ...wideTable("B")].join("\n");

  await stubTauri(page, {
    entries: [{ path: DOC, kind: "file", size: FIXTURE.length, mtime_ms: 0 }],
    files: { [DOC]: FIXTURE },
    config: { keys: { [TRIGGER_KEY]: "table.toggle-fullscreen" }, theme: "light" },
  });
  await page.goto("/");
  await page.locator(`.ft-row[title="${DOC}"]`).click();
  await configApplied(page);
  await expect(page.locator(".modeline-path")).toHaveText(DOC);
  await page.waitForTimeout(80);

  const openAt = async (needle: string) => {
    await caretAt(page, needle, 3);
    await page.keyboard.press(TRIGGER_PRESS);
    return overlayReading(page);
  };
  // 把编辑器滚到某段文本处（让视口外的第二张表/块进入发现范围）。
  const scrollToText = (needle: string) => page.evaluate((n) => {
    const el = document.querySelector(".cm-content") as unknown as { cmTile: { root: { view: any } } };
    const view = el.cmTile.root.view;
    const pos = view.state.doc.toString().indexOf(n);
    const block = view.lineBlockAt(pos);
    const scroller = document.querySelector(".cm-scroller") as HTMLElement;
    if (block && scroller) scroller.scrollTop = Math.max(0, block.top - 40);
  }, needle);
  const scrollBoth = () => page.evaluate(() => {
    const panel = document.querySelector(".lumir-table-fs-panel") as HTMLElement;
    panel.scrollLeft = 400; // 滚到最右端（被钳到最大可滚值）
    panel.scrollTop = 300; // 滚到最下方（被钳到最大可滚值）
  });

  // 另一张：A 滚到非原点 → 开 B。
  const a = await openAt("Deep Work A");
  expect(a.visible).toBe(true);
  expect(a.panelScrollLeft).toBe(0);
  expect(a.panelScrollTop).toBe(0);
  expect(a.panelScrollWidth).toBeGreaterThan(a.panelClientWidth);
  expect(a.panelScrollHeight).toBeGreaterThan(a.panelClientHeight);
  await scrollBoth();
  const aScrolled = await overlayReading(page);
  expect(aScrolled.panelScrollLeft).toBeGreaterThan(0);
  expect(aScrolled.panelScrollTop).toBeGreaterThan(0);
  await page.keyboard.press("Escape");
  await page.waitForTimeout(200); // 等 restoreFocus 的滚动落定，再滚到 B
  // 滚到表 B 的标题（表头行随之下滚进视口，domAtPos(table.from) 才能命中 grid）。
  // 表格 grid 翻转 + 滚动锚定会移动视口，这里用固定等待让 B 渲染，打开与否由 openAt 的 b.visible 自检。
  await scrollToText("## 宽表 B");
  await page.waitForTimeout(800);
  const b = await openAt("Deep Work B");
  expect(b.visible).toBe(true);
  // 确认打开的是 B 的克隆（不依赖虚拟化下可能漂移的编号，直接看快照文本）。
  const bSnapshotText = await page.evaluate(() => document.querySelector(".lumir-table-fs-snapshot")?.textContent ?? "");
  expect(bSnapshotText).toContain("Deep Work B");
  expect(b.panelScrollWidth).toBeGreaterThan(b.panelClientWidth);
  expect(b.panelScrollHeight).toBeGreaterThan(b.panelClientHeight);
  expect(b.panelScrollLeft).toBe(0);
  expect(b.panelScrollTop).toBe(0);

  // 同一张：B 滚到非原点 → 重开 B。
  await scrollBoth();
  const bScrolled = await overlayReading(page);
  expect(bScrolled.panelScrollLeft).toBeGreaterThan(0);
  expect(bScrolled.panelScrollTop).toBeGreaterThan(0);
  await page.keyboard.press("Escape");
  const bReopened = await openAt("Deep Work B");
  expect(bReopened.visible).toBe(true);
  expect(bReopened.panelScrollLeft).toBe(0);
  expect(bReopened.panelScrollTop).toBe(0);
});

test("5.4 快照保真：文本逐字节一致、inline 形态保留、计算样式与文档内表格一致", async ({ page }) => {
  await openDoc(page);
  await caretAt(page, "| 甲 |");
  await page.keyboard.press(TRIGGER_PRESS);
  await expect(overlay(page)).toBeVisible();

  const fidelity = await page.evaluate(() => {
    const doc = document.querySelectorAll(".cm-content .cm-lp-table")[0] as HTMLElement;
    const clone = document.querySelector(".lumir-table-fs-snapshot")!.firstElementChild as HTMLElement;
    const props = ["fontFamily", "fontSize", "lineHeight", "paddingTop", "paddingRight", "paddingBottom", "paddingLeft", "color", "backgroundColor", "borderRadius"] as const;
    const pick = (el: Element | null) => {
      if (el === null) return null;
      const cs = getComputedStyle(el);
      return Object.fromEntries(props.map((p) => [p, cs[p]]));
    };
    // inline 形态的渲染类（不是标签名：链接与行内代码在本仓渲染成 span，不是 <a>/<code>）。
    const forms = [".cm-lp-inline-code", ".cm-lp-link", ".cm-lp-link-mark", ".cm-lp-image", "img:not(.cm-widgetBuffer)"];
    return {
      docText: doc.textContent,
      cloneText: clone.textContent,
      formCounts: Object.fromEntries(
        forms.map((sel) => [sel, { doc: doc.querySelectorAll(sel).length, clone: clone.querySelectorAll(sel).length }]),
      ),
      docBuffer: doc.querySelectorAll("img.cm-widgetBuffer").length,
      cloneBuffer: clone.querySelectorAll("img.cm-widgetBuffer").length,
      docTrigger: doc.querySelectorAll(".lumir-table-fs-trigger").length,
      cloneTrigger: clone.querySelectorAll(".lumir-table-fs-trigger").length,
      docCellStyle: pick(doc.querySelector(".cm-lp-table-cell")),
      cloneCellStyle: pick(clone.querySelector(".cm-lp-table-cell")),
      // 行内形态自身的计算样式（主题 scope 镜像的判据：CM 主题规则 scope 到编辑器根，
      // 不镜像时行内代码会退回 sans / 13.5px，列宽跟着短一截）。
      docInlineCodeStyle: pick(doc.querySelector(".cm-lp-inline-code")),
      cloneInlineCodeStyle: pick(clone.querySelector(".cm-lp-inline-code")),
      docLinkStyle: pick(doc.querySelector(".cm-lp-link")),
      cloneLinkStyle: pick(clone.querySelector(".cm-lp-link")),
      docRows: doc.querySelectorAll(".cm-lp-table-row").length,
      cloneRows: clone.querySelectorAll(".cm-lp-table-row").length,
      cloneSnapshotClasses: document.querySelector(".lumir-table-fs-snapshot")!.className,
    };
  });

  // 文本逐字节一致（可见文本，含表头与所有 cell）。
  expect(fidelity.cloneText).toBe(fidelity.docText);
  // inline 形态**成对**保留：每种形态在克隆里的数量与源表逐类相同（行内代码 / 链接标记 /
  // 图片 widget；本仓的 cell 图片引用今天不是 widget 渲染，计数为 0 时两边同为 0——
  // 断言形态是「克隆不改变渲染形态」，不预设某一种形态一定在场）。
  for (const [sel, counts] of Object.entries(fidelity.formCounts)) {
    expect(counts.clone, sel).toBe(counts.doc);
  }
  expect(fidelity.formCounts[".cm-lp-inline-code"].doc).toBeGreaterThan(0);
  expect(fidelity.formCounts[".cm-lp-link"].doc).toBeGreaterThan(0);
  // 行数一致 + 克隆卫生（CM 运行态残留与触发钮都不进快照）。
  expect(fidelity.cloneRows).toBe(fidelity.docRows);
  expect(fidelity.docBuffer).toBeGreaterThan(0);
  expect(fidelity.cloneBuffer).toBe(0);
  expect(fidelity.cloneTrigger).toBe(0);
  // 计算样式对照：cell 与 inline 形态各自逐项相同（容器补齐 + 主题 scope 镜像）。
  expect(fidelity.cloneCellStyle).toEqual(fidelity.docCellStyle);
  expect(fidelity.cloneInlineCodeStyle).toEqual(fidelity.docInlineCodeStyle);
  expect(fidelity.cloneLinkStyle).toEqual(fidelity.docLinkStyle);
  // 镜像的是 scope 类（非 cm- 前缀的生成类），容器自己的类保留。
  expect(fidelity.cloneSnapshotClasses).toContain("lumir-table-fs-snapshot");
  expect(fidelity.cloneSnapshotClasses.split(/\s+/).filter((c) => !c.startsWith("cm-") && c !== "lumir-table-fs-snapshot").length).toBeGreaterThan(0);
});

test("5.2 三条关闭路径各自独立 + 关闭后焦点真的回到编辑器（行为判据）", async ({ page }) => {
  await openDoc(page);
  const original = await readDocument(page);
  await caretAt(page, "| 甲 |");
  const caret = await caretHead(page);

  const closed = async (label: string) => {
    await expect(overlay(page)).toBeHidden();
    expect((await overlayReading(page)).visible, label).toBe(false);
    // 行为判据：焦点真的在编辑器里 —— ⌃D 删掉 caret 后一个字符，⌘Z 复位。
    await page.keyboard.press("Control+d");
    await expect.poll(() => readDocument(page)).not.toBe(original);
    const afterDelete = await readDocument(page);
    expect(afterDelete.length, label).toBe(original.length - 1);
    await page.keyboard.press("Meta+z");
    await expect.poll(() => readDocument(page)).toBe(original);
    expect(await caretHead(page), label).toBe(caret);
  };

  // ① Esc（遮罩上就地消费）
  await page.keyboard.press(TRIGGER_PRESS);
  await expect(overlay(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await closed("Esc");

  // ② 点击遮罩（面板以外的区域）
  await caretAt(page, "| 甲 |");
  await page.keyboard.press(TRIGGER_PRESS);
  await expect(overlay(page)).toBeVisible();
  await page.mouse.click(4, 4);
  await closed("点击遮罩");

  // ③ 再执行一次同一命令（toggle）
  await caretAt(page, "| 甲 |");
  await page.keyboard.press(TRIGGER_PRESS);
  await expect(overlay(page)).toBeVisible();
  await page.keyboard.press(TRIGGER_PRESS);
  await closed("toggle");
});

test("5.3 遮罩持焦期间不穿透不动文档；关闭后文档与 caret 逐值不变", async ({ page }) => {
  await openDoc(page);
  const original = await readDocument(page);
  const caret = await caretAt(page, "| 甲 |");
  await page.keyboard.press(TRIGGER_PRESS);
  await expect(overlay(page)).toBeVisible();

  for (const key of ["Control+d", "Control+k", "Control+a", "Tab", "x", "a"]) {
    await page.keyboard.press(key);
  }
  const during = await overlayReading(page);
  expect(during.visible).toBe(true);
  expect(during.focusedInside).toBe(true);
  expect(await readDocument(page)).toBe(original);
  expect(await caretHead(page)).toBe(caret);

  await page.keyboard.press("Escape");
  await expect(overlay(page)).toBeHidden();
  expect(await readDocument(page)).toBe(original);
  expect(await readDocument(page)).toBe(SOURCE);
  expect(await caretHead(page)).toBe(caret);
});

test("5.5 降级表（非矩形）无入口；正常表有（配对正观测）", async ({ page }) => {
  await openDoc(page);

  // 负向：caret 落在非矩形表的源码里（整块降级，没有 grid DOM）。
  const caret = await caretAt(page, "| one | two | three |", 3);
  await page.keyboard.press(TRIGGER_PRESS);
  const degraded = await overlayReading(page);
  expect(degraded.count).toBe(0);
  expect(degraded.visible).toBe(false);
  // 事件未被消费 ⇒ 文档与 caret 逐值不变（不是「没反应」的空转）。
  expect(await readDocument(page)).toBe(SOURCE);
  expect(await caretHead(page)).toBe(caret);

  // 正观测：同文档里正常表命中（保证上面那条不是恒真）。
  await caretAt(page, "| 甲 |");
  await page.keyboard.press(TRIGGER_PRESS);
  const normal = await overlayReading(page);
  expect(normal.visible).toBe(true);
  expect(normal.label).toBe("Markdown 表格 1");

  // 焦点兜底（第四条路径）：把焦点移出遮罩即关闭且不抢焦点。
  await page.evaluate(() => (document.querySelector(".cm-content") as HTMLElement).focus());
  await expect(overlay(page)).toBeHidden();
});

test("5.6b 容器持焦时命中（命中条件 ③），caret 不在表内也能打开", async ({ page }) => {
  await openDoc(page);
  // 把 caret 放到表外的段落（命中条件 ② 为假）。
  await caretAt(page, "前段落", 1);
  await page.locator(".cm-lp-table-scroll").first().evaluate((el) => (el as HTMLElement).focus());
  expect(await page.evaluate(() => document.activeElement?.className ?? "")).toContain("cm-lp-table-scroll");

  await page.keyboard.press(TRIGGER_PRESS);
  const reading = await overlayReading(page);
  expect(reading.visible).toBe(true);
  expect(reading.label).toBe("Markdown 表格 1");

  // 焦点兜底断言：blur 关闭且不抢焦点（焦点去向由「谁抢走」决定）。
  await page.evaluate(() => (document.querySelector(".cm-content") as HTMLElement).focus());
  await expect(overlay(page)).toBeHidden();
  expect(await page.evaluate(() => document.activeElement?.className ?? "")).toContain("cm-content");
});

test("观感截图：遮罩在三主题下的样子（供 Alex 过目，不进基线）", async ({ page }) => {
  const dir = process.env.LUMIR_TABLE_FS_SHOT_DIR;
  test.skip(dir === undefined, "未设 LUMIR_TABLE_FS_SHOT_DIR：观感截图是证据产出，不进门禁");
  await openDoc(page);
  await caretAt(page, "| Deep Work |", 3);
  await page.keyboard.press(TRIGGER_PRESS);
  await expect(overlay(page)).toBeVisible();
  for (const theme of ["light", "dark", "eink"]) {
    await page.evaluate((t) => {
      document.documentElement.dataset.theme = t;
    }, theme);
    await page.waitForTimeout(80);
    await page.screenshot({ path: `${dir}/overlay-wide-${theme}.png` });
  }
  // 触发钮的浮现态（hover 时机）也留一张：静止态零足迹，只有 hover 帧有钮。
  await page.keyboard.press("Escape");
  await page.hover(".cm-lp-table-slot");
  await page.waitForTimeout(150);
  await page.screenshot({ path: `${dir}/trigger-hover-light.png` });
});

// ---------------------------------------------------------------------------
// 6.x 快照里的可激活元素（change align-snapshot-link-activation-dec11）
// ---------------------------------------------------------------------------

const LINKS_SOURCE = readFileSync(new URL("links.md", fixtureDir), "utf8");
const LINKS_DOC = "links.md";
const EXTERNAL_URL = "https://example.com/a";

/** 附件字节桩要 base64（与真后端 fs_read_attachment 的应答形状一致）。 */
function base64Of(text: string): string {
  let binary = "";
  for (const byte of new TextEncoder().encode(text)) binary += String.fromCharCode(byte);
  return btoa(binary);
}

const LINKS_VAULT: VaultFixture = {
  entries: [
    { path: LINKS_DOC, kind: "file", size: LINKS_SOURCE.length, mtime_ms: 0 },
    { path: "notes", kind: "dir", size: 0, mtime_ms: 0 },
    { path: "notes/示例笔记二.md", kind: "file", size: 20, mtime_ms: 0 },
    { path: "note-three.md", kind: "file", size: 20, mtime_ms: 0 },
    { path: "assets/sample.svg", kind: "file", size: SVG.length, mtime_ms: 0 },
  ],
  files: {
    [LINKS_DOC]: LINKS_SOURCE,
    "notes/示例笔记二.md": "# 示例笔记二\n\n笔记二正文。\n",
    "note-three.md": "# 笔记三\n\n笔记三正文。\n",
    "assets/sample.svg": SVG,
  },
  links: {
    "[[示例笔记二]]": {
      status: "resolved",
      path: "notes/示例笔记二.md",
      candidates: [],
      embed_target: null,
      anchor: { status: "none", heading: null, line: null },
    },
    "![[sample.svg]]": {
      status: "resolved",
      path: "assets/sample.svg",
      candidates: [],
      embed_target: "attachment",
      anchor: { status: "none", heading: null, line: null },
    },
  },
  // 方言嵌入 `![[sample.svg]]` 是 cell 里唯一会渲染成图片 widget 的引用形态（`![](…)` 在 cell 里保持源码，见 spec 已知边界）。
  attachments: { "assets/sample.svg": base64Of(SVG) },
  noteLinks: { [LINKS_DOC + "\nnote-three.md"]: "note-three.md" },
  config: { keys: { [TRIGGER_KEY]: "table.toggle-fullscreen" } },
};

async function openLinksDoc(page: Page): Promise<void> {
  await stubTauri(page, LINKS_VAULT);
  await page.goto("/");
  await page.locator('.ft-row[title="' + LINKS_DOC + '"]').click();
  await expect(page.locator(".cm-lp-table")).toHaveCount(2);
  await configApplied(page);
  await expect(page.locator(".modeline-path")).toHaveText(LINKS_DOC);
  // 异步渲染件都到位后再开遮罩（克隆取打开那一刻的 DOM）：wikilink 已解析、图片已载入。
  await expect(page.locator(".cm-lp-wikilink-resolved")).toHaveCount(1);
  await expect(page.locator(".cm-lp-image img")).toHaveCount(1);
  await page.waitForTimeout(80);
}

/** 打开第一张表（带链接那张）的全屏遮罩。 */
async function openLinksOverlay(page: Page): Promise<void> {
  await caretAt(page, "| 种类 |");
  await page.keyboard.press(TRIGGER_PRESS);
  await expect(overlay(page)).toBeVisible();
}

const snap = (page: Page): Locator => page.locator(".lumir-table-fs-snapshot");
const linkMenu = (page: Page): Locator => page.locator(".lumir-link-menu");
const lightboxOverlay = (page: Page): Locator => page.locator(".lumir-lightbox-overlay");
const activeTabName = (page: Page): Promise<string> =>
  page.locator(".tab.is-active .tab-name").innerText().then((s) => s.trim());

/** 焦点此刻落在哪：遮罩内的元素给文本 / 标识，其余给 outside。 */
function focusReading(page: Page) {
  return page.evaluate(() => {
    const active = document.activeElement as HTMLElement | null;
    const ov = document.querySelector(".lumir-table-fs-overlay") as HTMLElement | null;
    return {
      inside: ov !== null && active !== null && ov.contains(active),
      isOverlay: active === ov,
      text: active?.textContent?.trim() ?? "",
      tag: active?.tagName ?? "",
    };
  });
}

test("6.1 快照里的内部链接普通点击：遮罩收起、标签就地换到目标、不开第二个标签、焦点交给目标编辑器", async ({ page }) => {
  await openLinksDoc(page);
  for (const [label, locator, target] of [
    ["wikilink", () => snap(page).locator(".cm-lp-wikilink", { hasText: "示例笔记二" }), "notes/示例笔记二.md"],
    ["相对路径 md", () => snap(page).locator(".cm-lp-link", { hasText: "说明" }), "note-three.md"],
  ] as const) {
    await openLinksOverlay(page);
    await locator().click();
    await expect(overlay(page), label).toBeHidden();
    await expect.poll(() => activeTabName(page), label).toBe(target.split("/").pop()!);
    await expect(page.locator(".tab"), label).toHaveCount(1);
    await expect(page.locator(".cm-content"), label).toContainText(target.includes("示例") ? "笔记二正文" : "笔记三正文");
    // 焦点随跟随交给目标文档的编辑器。
    expect(await page.evaluate(() => document.activeElement?.classList.contains("cm-content") ?? false), label).toBe(true);
    // 不出现第二份打开请求：相对路径 md 只解析一次（wikilink 走 link_graph_resolve，不经 link_resolve_note）。
    expect((await noteResolves(page)).length, label).toBe(label === "wikilink" ? 0 : 1);
    expect(await openedUrls(page), label).toEqual([]);
    // 回到源文档再测下一条（重新装载，不依赖导航历史）。
    await openLinksDoc(page);
  }
});

test("6.2 快照里的内部链接 ⌘-点击：先收遮罩再新开标签", async ({ page }) => {
  await openLinksDoc(page);
  await openLinksOverlay(page);
  await snap(page).locator(".cm-lp-wikilink", { hasText: "示例笔记二" }).click({ modifiers: ["Meta"] });
  await expect(overlay(page)).toBeHidden();
  await expect(page.locator(".tab")).toHaveCount(2);
  await expect.poll(() => activeTabName(page)).toBe("示例笔记二.md");
  expect(await readDocument(page)).toContain("笔记二正文");
});

test("6.3 快照里的外链：普通点击弹菜单（首行完整 URL、无编辑项、遮罩不收），Esc 只关菜单且焦点回链接，⌘-点击直达", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await openLinksDoc(page);
  await openLinksOverlay(page);
  const original = await readDocument(page);
  const link = snap(page).locator(".cm-lp-link", { hasText: "外链" });

  await link.click();
  await expect(linkMenu(page)).toBeVisible();
  await expect(linkMenu(page).locator(".lumir-link-menu-target")).toHaveText(EXTERNAL_URL);
  await expect(linkMenu(page).locator(".lumir-link-menu-item > span:first-child")).toHaveText(["在浏览器打开", "复制链接"]);
  expect(await openedUrls(page)).toEqual([]);
  // 遮罩仍开、菜单叠在遮罩之上（菜单上沿内一点的最上层元素属于菜单）。
  await expect(overlay(page)).toBeVisible();
  const onTop = await page.evaluate(() => {
    const menu = document.querySelector(".lumir-link-menu") as HTMLElement;
    const r = menu.getBoundingClientRect();
    const top = document.elementFromPoint(r.left + r.width / 2, r.top + 8);
    return top !== null && menu.contains(top);
  });
  expect(onTop).toBe(true);

  // Esc 只关菜单，遮罩仍开，焦点回到被点的链接。
  await page.keyboard.press("Escape");
  await expect(linkMenu(page)).toHaveCount(0);
  await expect(overlay(page)).toBeVisible();
  expect((await focusReading(page)).inside).toBe(true);
  expect((await focusReading(page)).text).toBe("外链");

  // 菜单里的打开项：一次 open_external_url，遮罩仍开。
  await link.click();
  await linkMenu(page).locator(".lumir-link-menu-item").first().click();
  await expect.poll(() => openedUrls(page)).toEqual([EXTERNAL_URL]);
  await expect(overlay(page)).toBeVisible();
  await expect(linkMenu(page)).toHaveCount(0);

  // 复制项：剪贴板逐字等于 URL，遮罩仍开。
  await link.click();
  await linkMenu(page).locator(".lumir-link-menu-item").nth(1).click();
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(EXTERNAL_URL);
  await expect(overlay(page)).toBeVisible();

  // ⌘-点击直达：不经菜单，遮罩仍开。
  await link.click({ modifiers: ["Meta"] });
  await expect.poll(() => openedUrls(page)).toEqual([EXTERNAL_URL, EXTERNAL_URL]);
  await expect(linkMenu(page)).toHaveCount(0);
  await expect(overlay(page)).toBeVisible();

  // 文档没有被改动。
  expect(await readDocument(page)).toBe(original);
});

test("6.3b 快照里的 vault 内资产与纯锚点：资产弹菜单（用默认应用打开）、锚点给既有提示，遮罩都不收", async ({ page }) => {
  await openLinksDoc(page);
  await openLinksOverlay(page);

  await snap(page).locator(".cm-lp-link", { hasText: "手册" }).click();
  await expect(linkMenu(page)).toBeVisible();
  await expect(linkMenu(page).locator(".lumir-link-menu-item > span:first-child").first()).toHaveText("用默认应用打开");
  await linkMenu(page).locator(".lumir-link-menu-item").first().click();
  await expect.poll(() => openedPaths(page)).toEqual([{ from: LINKS_DOC, target: "files/manual.pdf" }]);
  await expect(overlay(page)).toBeVisible();

  await snap(page).locator(".cm-lp-link", { hasText: "去小节" }).click();
  await expect(page.locator(".lumir-toast").filter({ hasText: "暂不支持锚点跳转" })).toHaveCount(1);
  await expect(overlay(page)).toBeVisible();
  await expect(linkMenu(page)).toHaveCount(0);
});

test("6.4 键盘：Tab / ⇧Tab 在可激活元素间循环且不出遮罩，Enter 弹菜单、Esc 回链接；无可激活元素的表 Tab 就地消费", async ({ page }) => {
  await openLinksDoc(page);
  const original = await readDocument(page);
  await openLinksOverlay(page);

  // 可激活元素的文档序：笔记二 / 说明 / 外链 / 手册 / 去小节 / 图片。
  const count = await snap(page).locator("[data-lumir-act]").count();
  expect(count).toBe(6);
  const seen: string[] = [];
  for (let i = 0; i < count + 1; i += 1) {
    await page.keyboard.press("Tab");
    const f = await focusReading(page);
    expect(f.inside, "第 " + (i + 1) + " 次 Tab 仍在遮罩内").toBe(true);
    seen.push(f.isOverlay ? "<overlay>" : f.text || f.tag);
  }
  // 第 1 次落第一个、循环一圈后回到第一个。
  expect(seen.slice(0, 5)).toEqual(["示例笔记二", "说明", "外链", "手册", "去小节"]);
  expect(seen[count]).toBe(seen[0]);
  // ⇧Tab 反向：从第一个退回最后一个（图片）。
  await page.keyboard.press("Shift+Tab");
  expect((await focusReading(page)).tag).toBe("IMG");

  // 焦点落在外链上按 Enter：弹菜单；Esc 关菜单、焦点回到该链接、遮罩不收。
  await snap(page).locator(".cm-lp-link", { hasText: "外链" }).focus();
  await page.keyboard.press("Enter");
  await expect(linkMenu(page)).toBeVisible();
  expect(await openedUrls(page)).toEqual([]);
  await page.keyboard.press("Escape");
  await expect(linkMenu(page)).toHaveCount(0);
  await expect(overlay(page)).toBeVisible();
  expect((await focusReading(page)).text).toBe("外链");
  // ⌘⏎ 直达。
  await page.keyboard.press("Meta+Enter");
  await expect.poll(() => openedUrls(page)).toEqual([EXTERNAL_URL]);
  await expect(overlay(page)).toBeVisible();
  // 焦点在内部链接上按 Enter：先收遮罩、再就地跟随。
  await snap(page).locator(".cm-lp-link", { hasText: "说明" }).focus();
  await page.keyboard.press("Enter");
  await expect(overlay(page)).toBeHidden();
  await expect.poll(() => activeTabName(page)).toBe("note-three.md");

  // 回到源文档：没有可激活元素的第二张表 Tab 就地消费（焦点不动、不出遮罩）。
  await openLinksDoc(page);
  await caretAt(page, "| 甲 |");
  await page.keyboard.press(TRIGGER_PRESS);
  await expect(overlay(page)).toBeVisible();
  expect(await snap(page).locator("[data-lumir-act]").count()).toBe(0);
  await page.keyboard.press("Tab");
  await page.keyboard.press("Shift+Tab");
  const idle = await focusReading(page);
  expect(idle.isOverlay).toBe(true);
  expect(await readDocument(page)).toBe(original);
});

test("6.5 外观与行为一致：快照里每个 cursor 为 pointer 的元素点击都产生主动作，且四类主动作都被覆盖", async ({ page }) => {
  await openLinksDoc(page);
  await openLinksOverlay(page);
  const count = await page.evaluate(() => {
    const root = document.querySelector(".lumir-table-fs-snapshot")!;
    return [...root.querySelectorAll("*")].filter((el) => getComputedStyle(el).cursor === "pointer").length;
  });
  // 笔记 / 相对 / 外链 / 资产 / 锚点 各 1 个链接元素 + 1 张图：下限 6。
  expect(count).toBeGreaterThanOrEqual(6);

  const effects: string[] = [];
  for (let k = 0; k < count; k += 1) {
    if (k > 0) {
      await openLinksDoc(page);
      await openLinksOverlay(page);
    }
    const label = await page.evaluate((idx) => {
      const root = document.querySelector(".lumir-table-fs-snapshot")!;
      const el = [...root.querySelectorAll("*")].filter((e) => getComputedStyle(e).cursor === "pointer")[idx] as HTMLElement;
      el.setAttribute("data-census-probe", "1");
      return el.tagName + "." + el.className + "|" + (el.textContent?.trim() ?? "");
    }, k);
    await page.locator("[data-census-probe]").click();
    // 任一主动作的可观测结果：菜单 / 遮罩收起（跟随）/ 放大层 / 提示。
    let effect = "none";
    for (let i = 0; i < 20 && effect === "none"; i += 1) {
      effect = await page.evaluate(() => {
        if (document.querySelector(".lumir-link-menu") !== null) return "menu";
        const ov = document.querySelector(".lumir-table-fs-overlay") as HTMLElement | null;
        if (ov === null || ov.hidden) return "follow";
        const lb = document.querySelector(".lumir-lightbox-overlay") as HTMLElement | null;
        if (lb !== null && !lb.hidden) return "zoom";
        if (document.querySelector(".lumir-toast") !== null) return "toast";
        return "none";
      });
      if (effect === "none") await page.waitForTimeout(50);
    }
    expect(effect, "手形元素 #" + k + " " + label + " 点击无反应").not.toBe("none");
    effects.push(effect);
  }
  // 四类主动作都被普查到：菜单（外链 / 资产）、跟随（笔记 / 相对）、提示（锚点）、放大（图片）。
  expect(new Set(effects)).toEqual(new Set(["menu", "follow", "toast", "zoom"]));
});

test("6.6 快照里的图片单击打开放大层（叠在遮罩之上），Esc 只关放大层、焦点回遮罩", async ({ page }) => {
  await openLinksDoc(page);
  await openLinksOverlay(page);
  const img = snap(page).locator(".cm-lp-image img");
  await expect(img).toHaveCount(1);
  await expect.poll(() => img.evaluate((el) => (el as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
  await img.click();
  await expect(lightboxOverlay(page)).toBeVisible();
  await expect(overlay(page)).toBeVisible();
  // 放大层压在全屏遮罩之上（视口中心点的最上层元素属于放大层）。
  const lbOnTop = await page.evaluate(() => {
    const lb = document.querySelector(".lumir-lightbox-overlay") as HTMLElement;
    const top = document.elementFromPoint(window.innerWidth / 2, window.innerHeight / 2);
    return top !== null && lb.contains(top);
  });
  expect(lbOnTop).toBe(true);
  expect(await page.locator(".lumir-lightbox-img").getAttribute("alt")).toBe("![[sample.svg]]");
  await page.keyboard.press("Escape");
  await expect(lightboxOverlay(page)).toBeHidden();
  await expect(overlay(page)).toBeVisible();
  expect((await focusReading(page)).inside).toBe(true);
  // 遮罩自己的 Esc 随后照常关闭。
  await page.keyboard.press("Escape");
  await expect(overlay(page)).toBeHidden();
});

test("6.7 起止都在链接文字内的拖拽（位移超过点击抖动）不激活链接", async ({ page }) => {
  await openLinksDoc(page);
  await openLinksOverlay(page);
  const link = snap(page).locator(".cm-lp-link", { hasText: "外链" });
  const box = (await link.boundingBox())!;
  // 起止都落在链接文字内（mouseup 与 mousedown 同一元素 ⇒ 浏览器照常派发 click），位移明显超过点击抖动：
  // 区分「拖拽」与「点击」的只有位移 / 选区判据，而不是「click 落在了别的元素上」。
  expect(box.width).toBeGreaterThan(14);
  await page.mouse.move(box.x + 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width - 2, box.y + box.height / 2, { steps: 6 });
  await page.mouse.up();
  await expect(linkMenu(page)).toHaveCount(0);
  expect(await openedUrls(page)).toEqual([]);
  await expect(overlay(page)).toBeVisible();
  // 正观测：同一个链接原地点击（无位移）确实会弹菜单——上面的「没弹」不是链接本身点不动。
  await link.click();
  await expect(linkMenu(page)).toBeVisible();
});
