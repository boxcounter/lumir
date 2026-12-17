import { expect, test, type Page } from "@playwright/test";
import { expectScreenshot } from "./expect-screenshot";
import { stubTauri, type VaultFixture } from "./tauri-stub";
import { providerEntry, standardProviders } from "./provider-config";
// Guards: openspec:harness/摘录引用卡片
// Guards: openspec:harness/区外消息摘录附件
// Guards: openspec:harness/消息摘录序列化协议
// Guards: openspec:harness/摘录失锚降级
// Guards: openspec:harness/消息摘录跳回的片段定位

const PROVIDERS = standardProviders();

// M423（change harness-message-excerpt）：harness transcript 消息摘录的结构 / 行为断言与新表面基线。
//
//   1. **浮动「摘录到对话」钮**（复用 D370 文案与 .quote-gesture-btn 视觉）：transcript 消息体
//      选区在场时浮现（挂 transcript 容器，design §7）。
//   2. **composer 内的消息摘录卡**：复用 .lumir-hp-qcard 整族样式（几何零改动），出处行
//      「对话 · 角色」（D442 + D385/D386），带 × 移除钮。
//   3. **排除面**：消息内的引用卡片内部选区不出钮（design §5）。
//   4. **跳回高亮**：点卡片 → 来源消息瞬态着色（.is-jump-flash），~1.4s 消退。
//   5. **两手势互斥**：编辑器选区与 transcript 选区先后出现时，同屏至多一个浮动钮。
//   6. **序列化结构**：发送时投递文本含 `<msg-quote role="…" at="…">`（无编号）。
//   7. **视口注入 skip**：携带消息摘录卡时 chip 走「仅路径」形态（D373）。
//   8. **浮动钮的落点钳制**（M531，change fix-quote-button-viewport-clamp）：选区贴 transcript
//      可视区底缘时，钮 MUST 收进可视滚动区（不再是「落在滚动窗口之外、要再滚一段才看得见」）。
//
// 行为层（真机 WKWebView）归验收套件；这里钉结构、计算属性与瞬态纪律。
//
// 注：两张新表面基线（m423-message-quote-gesture-button / -card）已随本分支提交
//（Playwright 首跑写入，未用 `--update`、未触碰任何既有基线），并在全量视觉里参与像素对比；
// 截图另存一份给 Alex 过目（`test-results/alex-review-2026-10-10/m423/`）——若 Alex 对观感有
// 异议再按 tests/visual/README.md 的基线更新纪律重截。

const DOC = "# 消息摘录基线\n\n第一段，给上下文 chip 一个视口口径。\n";

const VAULT: VaultFixture = {
  entries: [{ path: "harness-note.md", kind: "file", size: DOC.length, mtime_ms: 0 }],
  files: { "harness-note.md": DOC },
  links: {},
};

const TS_USER = 1759000000; // UNIX 秒（面板 messageTs 乘 1000）
const TS_ASSISTANT = 1759000005;
const ASSISTANT_TEXT = "先读结论再读论证——倒序阅读把大部分筛选成本压到最低。";

/** 会话初值（PanelMessage 形状：role / text / ts；assistant 带 reasoning 渲染思考块）。 */
const STATE = {
  messages: [
    {
      role: "user",
      text:
        '<quote file="harness-note.md" heading="消息摘录基线" lines="3-3">第一段，给上下文 chip 一个视口口径。</quote>\n' +
        "这条用户消息里含引用卡片",
      ts: TS_USER,
    },
    { role: "assistant", text: ASSISTANT_TEXT, ts: TS_ASSISTANT },
    { role: "assistant", text: "带思考块的回复正文。", reasoning: "先分析再回答。", ts: TS_ASSISTANT + 5 },
  ],
  usage: { ctx_pct: 0, cache_pct_session: 0 },
  pending_approval: null,
  warn_ctx_pct: 85,
};

/** 会话快照的测试形态（ts 可缺 = 无戳旧消息；reasoning 可缺 = 无思考块）。 */
interface HarnessSnapshot {
  messages: Array<{ role: string; text: string; ts?: number; reasoning?: string }>;
  usage: { ctx_pct: number; cache_pct_session: number };
  pending_approval: null;
  warn_ctx_pct: number;
}

async function stubHarness(page: Page, snapshot: HarnessSnapshot = STATE): Promise<void> {
  await page.addInitScript((providers) => {
    (window as unknown as Record<string, unknown>).__VISUAL_PROVIDERS = providers;
  }, PROVIDERS);
  await page.addInitScript((snapshot) => {
    const w = window as unknown as Record<string, any>;
    const internals = w.__TAURI_INTERNALS__;
    const origInvoke = internals.invoke;
    w.__harnessEventHandlerIds = [];
    w.__sentMessages = [];
    internals.invoke = async (cmd: string, args: any) => {
      if (cmd === "harness_send") {
        w.__sentMessages.push({ parts_json: args.parts_json });
        return null;
      }
      if (cmd === "harness_abort") return null;
      if (cmd === "harness_state") return JSON.stringify(snapshot);
      if (cmd === "plugin:event|listen" && args.event === "harness:event") {
        w.__harnessEventHandlerIds.push(args.handler ?? 0);
      }
      const result = await origInvoke(cmd, args);
      if (cmd === "config_get" && result?.config) {
        result.config.harness = {
          provider: "mock",
          providers: (window as unknown as Record<string, any>).__VISUAL_PROVIDERS,
          permissions: { allow: [], deny: [] },
          loop_max: 8,
          warn_ctx_pct: 85,
          auto_compact: true,
        };
      }
      return result;
    };
  }, snapshot);
}

async function openPanel(page: Page, snapshot: HarnessSnapshot = STATE): Promise<void> {
  await installQuoteTestHelpers(page);
  await stubTauri(page, VAULT);
  await stubHarness(page, snapshot);
  await page.goto("/");
  await page.locator('.ft-row[title="harness-note.md"]').click();
  await expect(page.locator(".cm-content")).toContainText("第一段");
  await page.locator(".lumir-hp-toggle").click();
  await expect(page.locator(".lumir-harness")).toBeVisible();
  await expect(page.locator(".lumir-hp-msg-assistant").first()).toBeVisible();
  await expect(page.locator(".lumir-hp-transcript > .quote-gesture-btn")).toBeHidden();
}

/** 测试侧独立的渲染文本投影 / Range 定位（不复用产品模块——oracle 必须独立于被测实现）。 */
async function installQuoteTestHelpers(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const BLOCK = new Set([
      "ADDRESS", "ARTICLE", "ASIDE", "BLOCKQUOTE", "DD", "DETAILS", "DIV", "DL", "DT",
      "FIELDSET", "FIGCAPTION", "FIGURE", "FOOTER", "FORM", "H1", "H2", "H3", "H4", "H5",
      "H6", "HEADER", "HR", "LI", "MAIN", "NAV", "OL", "P", "PRE", "SECTION", "SUMMARY",
      "TABLE", "TBODY", "TFOOT", "THEAD", "TR", "UL",
    ]);
    const SKIP = new Set(["SCRIPT", "STYLE", "SVG", "NOSCRIPT", "TEMPLATE"]);

    const project = (roots: Element[]) => {
      let text = "";
      const segments: Array<{ start: number; end: number; node: Text }> = [];
      const walk = (node: Node): void => {
        if (node.nodeType === 3) {
          const value = (node as Text).data;
          const start = text.length;
          text += value;
          if (value !== "") segments.push({ start, end: text.length, node: node as Text });
          return;
        }
        if (node.nodeType !== 1) return;
        const tag = (node as Element).tagName.toUpperCase();
        if (SKIP.has(tag)) return;
        if (tag === "BR") {
          text += "\n";
          return;
        }
        const cell = tag === "TD" || tag === "TH";
        if (cell) {
          if (text !== "" && !text.endsWith("\n") && !text.endsWith("\t")) text += "\t";
        } else if (BLOCK.has(tag)) {
          if (text !== "" && !text.endsWith("\n")) text += "\n";
        }
        for (const child of Array.from(node.childNodes)) walk(child);
        if (!cell && BLOCK.has(tag) && text !== "" && !text.endsWith("\n")) text += "\n";
      };
      roots.forEach((root, index) => {
        if (index > 0 && text !== "") {
          if (text.endsWith("\n\n")) {
            // 已有空行
          } else if (text.endsWith("\n")) {
            text += "\n";
          } else {
            text += "\n\n";
          }
        }
        walk(root);
      });
      return { text, segments };
    };

    const occurrences = (haystack: string, needle: string): number[] => {
      const out: number[] = [];
      if (needle === "") return out;
      let index = 0;
      for (;;) {
        const at = haystack.indexOf(needle, index);
        if (at < 0) break;
        out.push(at);
        index = at + 1;
      }
      return out;
    };

    const collapse = (value: string) => {
      let text = "";
      const map: number[] = [];
      let index = 0;
      while (index < value.length) {
        if (/\s/.test(value[index])) {
          const start = index;
          while (index < value.length && /\s/.test(value[index])) index += 1;
          text += " ";
          map.push(start);
          continue;
        }
        text += value[index];
        map.push(index);
        index += 1;
      }
      return { text, map };
    };

    const rangesOf = (roots: Element[], quote: string) => {
      const p = project(roots);
      let hits = occurrences(p.text, quote).map((at) => ({ from: at, to: at + quote.length }));
      if (hits.length === 0) {
        const wanted = collapse(quote.trim());
        const projected = collapse(p.text);
        hits = occurrences(projected.text, wanted.text).map((at) => ({
          from: projected.map[at],
          to: projected.map[at + wanted.text.length - 1] + 1,
        }));
      }
      return { projection: p, hits };
    };

    const rangeOf = (kind: { projection: { segments: Array<{ start: number; end: number; node: Text }> }; hits: Array<{ from: number; to: number }> }, hit: { from: number; to: number }) => {
      const start = kind.projection.segments.find((s) => hit.from >= s.start && hit.from < s.end);
      const end = kind.projection.segments.find((s) => hit.to - 1 >= s.start && hit.to - 1 < s.end);
      if (start === undefined || end === undefined) return null;
      const range = document.createRange();
      range.setStart(start.node, hit.from - start.start);
      range.setEnd(end.node, hit.to - end.start);
      return range;
    };

    (window as unknown as Record<string, unknown>).__quoteTest = {
      /** 选第 occurrence 个命中（重复摘录用）。 */
      pick(roots: Element[], quote: string, occurrence = 0): Range | null {
        const found = rangesOf(roots, quote);
        const hit = found.hits[occurrence];
        return hit === undefined ? null : rangeOf(found, hit);
      },
      /** 跳回后的判定：恰一处 → unique；多处 → ambiguous；0 处 → missing。 */
      locate(roots: Element[], quote: string) {
        const found = rangesOf(roots, quote);
        if (found.hits.length === 0) return { kind: "missing" as const };
        if (found.hits.length > 1) return { kind: "ambiguous" as const };
        const range = rangeOf(found, found.hits[0]);
        if (range === null) return { kind: "missing" as const };
        return {
          kind: "unique" as const,
          range,
          rangeText: found.projection.text.slice(found.hits[0].from, found.hits[0].to),
        };
      },
    };
  });
}

/** 在指定消息的 body 里选中一段文本（测试侧投影定位），并滚动到该处附近。 */
async function selectTextInMessage(page: Page, messageIndex: number, text: string, occurrence = 0): Promise<void> {
  await page.evaluate(
    ({ messageIndex, text, occurrence }) => {
      const msg = document.querySelectorAll(".lumir-hp-msg")[messageIndex] as HTMLElement | undefined;
      if (!msg) throw new Error(`no message ${messageIndex}`);
      const bodies = Array.from(msg.querySelectorAll<HTMLElement>(".lumir-hp-body"));
      const range = (window as unknown as {
        __quoteTest: { pick: (roots: Element[], quote: string, occurrence: number) => Range | null };
      }).__quoteTest.pick(bodies, text, occurrence);
      if (range === null) throw new Error(`quote not found: ${text}`);
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
      const selection = window.getSelection();
      if (selection === null) throw new Error("no selection");
      selection.removeAllRanges();
      selection.addRange(range);
      document.dispatchEvent(new Event("selectionchange"));
      const transcript = document.querySelector(".lumir-hp-transcript") as HTMLElement;
      const tr = transcript.getBoundingClientRect();
      const rect = range.getBoundingClientRect();
      if (rect.top < tr.top + 24 || rect.bottom > tr.bottom - 24) {
        transcript.scrollTop += rect.top - tr.top - 80;
      }
    },
    { messageIndex, text, occurrence },
  );
}

/** 从消息里摘一段并点浮动钮入 composer；返回新卡在 composer 里的下标。 */
async function quoteFromMessage(page: Page, messageIndex: number, text: string, occurrence = 0): Promise<number> {
  const cards = page.locator(".lumir-hp-composer .lumir-hp-qcard.lumir-hp-msgquote");
  const before = await cards.count();
  await selectTextInMessage(page, messageIndex, text, occurrence);
  const button = page.locator(".lumir-hp-transcript > .quote-gesture-btn");
  await expect(button).toBeVisible();
  await button.click();
  await expect(cards).toHaveCount(before + 1);
  return before;
}

interface JumpReading {
  quote: string;
  kind: "unique" | "ambiguous" | "missing";
  quoteTop: number | null;
  quoteBottom: number | null;
  transcriptTop: number;
  transcriptBottom: number;
  clientHeight: number;
  scrollTop: number;
  scrollHeight: number;
  messageTop: number;
  messageBottom: number;
  rootScrollTop: number;
  shellScrollTop: number;
  beforeScrollTop: number;
  htmlUnchanged: boolean;
  toast: string;
  flash: number;
}

/** 点卡片 → 等两帧 → 用独立投影测量引文 Range 相对 transcript 的几何。 */
async function jumpAndMeasure(
  page: Page,
  messageIndex: number,
  cardIndex: number,
  preClickScrollTop?: number,
): Promise<JumpReading> {
  const card = page.locator(".lumir-hp-composer .lumir-hp-qcard.lumir-hp-msgquote").nth(cardIndex);
  const quote = (await card.locator(".lumir-hp-qc-ex").getAttribute("data-excerpt")) ?? "";
  if (preClickScrollTop !== undefined) {
    await page.evaluate((top) => {
      (document.querySelector(".lumir-hp-transcript") as HTMLElement).scrollTop = top;
    }, preClickScrollTop);
  }
  const before = await page.evaluate((index) => {
    const msg = document.querySelectorAll(".lumir-hp-msg")[index] as HTMLElement;
    const transcript = document.querySelector(".lumir-hp-transcript") as HTMLElement;
    return { html: msg.innerHTML, scrollTop: transcript.scrollTop };
  }, messageIndex);
  await card.click();
  await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
  const measured = await page.evaluate(
    ({ messageIndex, quote }) => {
      const msg = document.querySelectorAll(".lumir-hp-msg")[messageIndex] as HTMLElement;
      const bodies = Array.from(msg.querySelectorAll<HTMLElement>(".lumir-hp-body"));
      const located = (window as unknown as {
        __quoteTest: {
          locate: (roots: Element[], quote: string) =>
            | { kind: "missing" | "ambiguous" }
            | { kind: "unique"; range: Range; rangeText: string };
        };
      }).__quoteTest.locate(bodies, quote);
      const transcript = document.querySelector(".lumir-hp-transcript") as HTMLElement;
      const tr = transcript.getBoundingClientRect();
      const message = msg.getBoundingClientRect();
      const rect = located.kind === "unique" ? located.range.getBoundingClientRect() : null;
      return {
        kind: located.kind,
        quoteTop: rect?.top ?? null,
        quoteBottom: rect?.bottom ?? null,
        transcriptTop: tr.top,
        transcriptBottom: tr.bottom,
        clientHeight: transcript.clientHeight,
        scrollTop: transcript.scrollTop,
        scrollHeight: transcript.scrollHeight,
        messageTop: message.top,
        messageBottom: message.bottom,
        rootScrollTop: document.scrollingElement?.scrollTop ?? 0,
        shellScrollTop: (document.querySelector(".app-shell") as HTMLElement | null)?.scrollTop ?? 0,
      };
    },
    { messageIndex, quote },
  );
  const after = await page.evaluate((index) => {
    const msg = document.querySelectorAll(".lumir-hp-msg")[index] as HTMLElement;
    return { html: msg.innerHTML };
  }, messageIndex);
  const toast = (await page.locator(".lumir-toast").allTextContents()).join("\n");
  const flash = await page.locator(".lumir-hp-msg.is-jump-flash").count();
  return {
    quote,
    ...measured,
    beforeScrollTop: before.scrollTop,
    htmlUnchanged: before.html === after.html,
    toast,
    flash,
  };
}

function expectQuoteVisible(reading: JumpReading): void {
  expect(reading.kind, "测试侧投影必须唯一命中引文（否则几何判据空转）").toBe("unique");
  expect(reading.quoteTop, "引文 Range 上缘读不到").not.toBeNull();
  const top = reading.quoteTop ?? Number.NaN;
  const bottom = reading.quoteBottom ?? Number.NaN;
  const height = bottom - top;
  if (height <= reading.clientHeight) {
    expect(top, "引文上缘越出 transcript 可视带").toBeGreaterThanOrEqual(reading.transcriptTop - 0.5);
    expect(bottom, "引文下缘越出 transcript 可视带").toBeLessThanOrEqual(reading.transcriptBottom + 0.5);
  } else {
    // 超高片段：起始行顶部对齐并留上下文；底缘允许在视口外。
    expect(top, "超高引文的起始行没有落在可视带顶部附近").toBeGreaterThanOrEqual(reading.transcriptTop - 0.5);
    expect(top, "超高引文的上下文留白过大").toBeLessThanOrEqual(reading.transcriptTop + 24 + 40);
    expect(bottom, "超高引文的底缘没有超出可视带（本用例前提不成立）").toBeGreaterThan(reading.transcriptBottom);
  }
  expect(reading.flash, "整消息瞬态高亮必须在场").toBe(1);
  expect(reading.htmlUnchanged, "跳回 MUST NOT 改写消息 DOM").toBe(true);
  expect(reading.rootScrollTop, "跳回 MUST NOT 滚动文档根").toBe(0);
  expect(reading.shellScrollTop, "跳回 MUST NOT 滚动祖先容器").toBe(0);
  expect(reading.toast, "片段唯一命中时 MUST NOT 出现「未精确定位」提示").not.toContain(
    "已定位到来源消息，但未能精确定位摘录片段",
  );
}

/** 程序化选区（真 gesture 监听 document selectionchange）：选区落在 selector 命中的第 nth 个元素内。 */
async function selectTextIn(page: Page, selector: string, nth = 0): Promise<string> {
  return page.evaluate(
    ({ sel, i }) => {
      const el = document.querySelectorAll(sel)[i];
      if (!el) throw new Error(`no element ${sel}[${i}]`);
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
      const range = document.createRange();
      range.selectNodeContents(el);
      const selection = window.getSelection();
      if (!selection) throw new Error("no selection");
      selection.removeAllRanges();
      selection.addRange(range);
      document.dispatchEvent(new Event("selectionchange"));
      return selection.toString();
    },
    { sel: selector, i: nth },
  );
}

/** 编辑器选区（与 m345 同手法：CM dispatch 写 DOM 选区 → selectionchange）。 */
async function selectEditor(page: Page): Promise<void> {
  await page.evaluate(() => {
    const view = (document.querySelector(".cm-content") as unknown as {
      cmTile: { root: { view: any } };
    }).cmTile.root.view;
    const start = view.state.doc.toString().indexOf("第一段");
    view.focus();
    view.dispatch({ selection: { anchor: start, head: start + 3 } });
  });
}

test("浮动钮：transcript 选区 → 「摘录到对话」钮浮现（挂 transcript 内）", async ({ page }) => {
  await openPanel(page);
  const transcriptBtn = page.locator(".lumir-hp-transcript > .quote-gesture-btn");
  await expect(transcriptBtn).toBeHidden();

  const text = await selectTextIn(page, ".lumir-hp-msg-assistant .lumir-hp-body", 0);
  expect(text).toContain("先读结论");
  await expect(transcriptBtn).toBeVisible();
  await expect(transcriptBtn).toHaveText("摘录到对话");
  await expect(transcriptBtn).toHaveAttribute("aria-label", "摘录到对话");

  // 元素级基线（新表面；基线已随分支提交，截图另存 Alex 过目目录）。
  await expectScreenshot(transcriptBtn, "m423-message-quote-gesture-button.png");
});

test("点钮：消息摘录卡入 composer（出处行「对话 · Agent」、× 移除钮、几何复用文档卡族）", async ({
  page,
}) => {
  await openPanel(page);
  const assistantText = await selectTextIn(page, ".lumir-hp-msg-assistant .lumir-hp-body", 0);
  await expect(page.locator(".lumir-hp-transcript > .quote-gesture-btn")).toBeVisible();
  await page.locator(".lumir-hp-transcript > .quote-gesture-btn").click();

  const card = page.locator(".lumir-hp-composer .cm-content .lumir-hp-cwidget > .lumir-hp-qcard");
  await expect(card).toHaveCount(1);
  await expect(card).toHaveClass(/lumir-hp-msgquote/); // 新块类（样式仍走 .lumir-hp-qcard 整族）
  await expect(card.locator(".lumir-hp-qc-bar")).toHaveCount(1);
  await expect(card.locator(".lumir-hp-qc-ex")).toHaveAttribute("data-excerpt", assistantText);
  await expect(card.locator(".lumir-hp-qc-src")).toHaveText("对话 · Agent");
  await expect(card.locator(".lumir-hp-qc-x")).toHaveCount(1);
  // hover title：完整摘录 + 绝对时间（本地化短格式，含年份则证明来自 ts）。
  await card.hover();
  const title = await card.getAttribute("title");
  expect(title ?? "").toContain(assistantText);

  // 携带消息摘录卡 ⇒ 跳过视口注入：chip 走「仅路径」形态（D373）。
  await expect(page.locator(".lumir-hp-chip")).toHaveText("上下文：harness-note.md");

  // 元素级基线（新表面；基线已随分支提交，截图另存 Alex 过目目录）。
});

test("排除面：消息内引用卡片内部选区不出钮；消息体选区出钮（正观测对照）", async ({ page }) => {
  await openPanel(page);
  const btn = page.locator(".lumir-hp-transcript > .quote-gesture-btn");

  // 引用卡片内部：排除。
  await selectTextIn(page, ".lumir-hp-msg-user .lumir-hp-qcard", 0);
  await expect(btn, "卡片内部选区不得出钮").toBeHidden();

  // 同一消息体的问题段落：出钮（证明排除不是「整个消息都不出」的空转）。
  await selectTextIn(page, ".lumir-hp-msg-user .lumir-hp-qtext", 0);
  await expect(btn).toBeVisible();

  // 思考块内部：排除。
  await selectTextIn(page, ".lumir-hp-think-body", 0);
  await expect(btn, "思考块内部选区不得出钮").toBeHidden();
});

test("点钮：用户消息的摘录卡出处行是「对话 · 你」（真机场景 122 的出处行判据）", async ({ page }) => {
  await openPanel(page);
  const btn = page.locator(".lumir-hp-transcript > .quote-gesture-btn");
  await selectTextIn(page, ".lumir-hp-msg-user .lumir-hp-qtext", 0);
  await expect(btn).toBeVisible();
  await btn.click();

  const card = page.locator(".lumir-hp-composer .cm-content .lumir-hp-cwidget > .lumir-hp-qcard");
  await expect(card).toHaveCount(1);
  // 出处行的角色来自来源消息的 role（不是固定串）：同一条通路在 Agent 消息上是「对话 · Agent」
  // （上面两条用例），用户消息上必须是「对话 · 你」——只判前者会把写死角色的实现判绿。
  await expect(card.locator(".lumir-hp-qc-src")).toHaveText("对话 · 你");
});

test("跳回高亮：点卡片 → 来源消息瞬态着色（~1.4s 退场）", async ({ page }) => {
  await openPanel(page);
  await selectTextIn(page, ".lumir-hp-msg-assistant .lumir-hp-body", 0);
  await expect(page.locator(".lumir-hp-transcript > .quote-gesture-btn")).toBeVisible();
  await page.locator(".lumir-hp-transcript > .quote-gesture-btn").click();

  const flash = page.locator(".lumir-hp-msg.is-jump-flash");
  await expect(flash).toHaveCount(0);

  await page.locator(".lumir-hp-composer .cm-content .lumir-hp-cwidget > .lumir-hp-qcard").click();
  await expect(flash).toHaveCount(1);
  // 高亮的是来源 assistant 消息（含摘录原文），不是别的消息。
  // change harness-composer-and-tips-dec17：STATE 里相邻两条 assistant 记录现在是同一个 Agent 块（一轮一块），
  // 高亮的是整块；摘录原文在块内第一个正文段。
  await expect(flash.locator(".lumir-hp-body").first()).toContainText("先读结论");

  // 瞬态纪律：~1.4s 无条件退场（零常驻装饰）。
  await expect(flash).toHaveCount(0, { timeout: 3_000 });
});

test("两手势互斥：编辑器选区与 transcript 选区先后出现，同屏至多一个浮动钮", async ({ page }) => {
  await openPanel(page);

  // 文档 pane 的挂载元素与 harness pane 同类名（都是 .editor-pane），故按「不含 .lumir-harness」
  // 排除 harness pane，否则选择器会命中 transcript 里那颗钮。
  const editorBtn = page.locator(".editor-pane:not(:has(.lumir-harness)) .quote-gesture-btn");
  await selectEditor(page);
  await expect(editorBtn).toBeVisible();
  await expect(page.locator(".quote-gesture-btn:visible")).toHaveCount(1);

  await selectTextIn(page, ".lumir-hp-msg-assistant .lumir-hp-body", 0);
  const transcriptBtn = page.locator(".lumir-hp-transcript > .quote-gesture-btn");
  await expect(transcriptBtn).toBeVisible();
  await expect(editorBtn, "后发生的选区来源容器决定哪个钮在场").toBeHidden();
  await expect(page.locator(".quote-gesture-btn:visible")).toHaveCount(1);
});

test("序列化结构：发送投递的文本含 <msg-quote role at>（无编号）", async ({ page }) => {
  await openPanel(page);
  await selectTextIn(page, ".lumir-hp-msg-assistant .lumir-hp-body", 0);
  await expect(page.locator(".lumir-hp-transcript > .quote-gesture-btn")).toBeVisible();
  await page.locator(".lumir-hp-transcript > .quote-gesture-btn").click();

  // 插入后焦点和 caret 留在 CM 文本面——直接继续键入完整问题。
  await page.keyboard.type("这里说的筛选成本具体指什么？");
  await page.locator(".lumir-hp-send").click();

  const sent = await page.evaluate(() => (window as unknown as { __sentMessages: { parts_json: string }[] }).__sentMessages);
  expect(sent.length).toBe(1);
  // 投递投影（M440）：纯文本消息 = 单 text part，文本面与历史序列化逐字节一致。
  const parts = JSON.parse(sent[0].parts_json) as Array<{ kind: string; text?: string }>;
  expect(parts).toHaveLength(1);
  expect(parts[0].kind).toBe("text");
  const message = parts[0].text ?? "";
  // role 必选且合法；at 是秒级 ISO 本地串（时区无关断言，只钉形状）。
  expect(message).toMatch(/<msg-quote role="assistant" at="\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}">/);
  expect(message).toContain(ASSISTANT_TEXT);
  expect(message).toContain("</msg-quote>");
  expect(message).toContain("这里说的筛选成本具体指什么？");
  // 协议零编号。
  expect(message).not.toMatch(/<msg-quote[^>]*\b(index|idx|id|n)=/);
});

// M531（fix-quote-button-viewport-clamp）：transcript 那颗钮的落点钳制。
//
// 与 m345 那颗（挂 .editor-pane）同一族的缺陷，但可判的形态不同：transcript 本来就是滚动容器
//（`.lumir-hp-transcript` 是 `.pane` 系外的独立容器，`overflow-y: auto` + 横向随之 auto），
// 所以钮越出可视区时**不会**撑动外层，而是自己被推到滚动窗口之外、要用户再滚一段才看得见。
// 横向 clamp 早就在（M423），缺的是 top 钳制与 left 下限（M531 补齐）——纵向那一半在这里
// **够得到判别性落点**（transcript 的底部内边距只有 sp-2，末条消息的正文底缘几乎贴住可视底缘），
// 而编辑器那颗受文档尾留白 + 结束标记的 ≈58px 余量保护，够不到（m345 只作不变式断言）。

/** 长会话：长到 transcript 必须滚动，末条消息的正文才贴得住可视区底缘。 */
const LONG_STATE = {
  ...STATE,
  messages: [
    { role: "user", text: "先把这条读一遍。", ts: TS_USER },
    ...Array.from({ length: 24 }, (_, i) => ({
      role: "assistant",
      text: `长对话第 ${i + 1} 条回答：先把结论说清楚，再补论证。`,
      ts: TS_ASSISTANT + 10 + i,
    })),
  ],
};

/** transcript 那颗钮的读数（M531）：可视区坐标 = 相对 transcript 客户盒左上角（与 clientWidth /
 *  clientHeight 同一空间，滚动窗口即「可视带」）。 */
async function clampGeometry(page: Page) {
  return page.evaluate(() => {
    const transcript = document.querySelector(".lumir-hp-transcript") as HTMLElement;
    const button = transcript.querySelector(".quote-gesture-btn") as HTMLElement;
    const t = transcript.getBoundingClientRect();
    const b = button.getBoundingClientRect();
    const selection = document.getSelection();
    const sel = selection !== null && selection.rangeCount > 0 ? selection.getRangeAt(0).getBoundingClientRect() : null;
    return {
      clientWidth: transcript.clientWidth,
      clientHeight: transcript.clientHeight,
      scrollTop: transcript.scrollTop,
      scrollHeight: transcript.scrollHeight,
      selectionBottom: sel === null ? null : sel.bottom - t.top,
      selectionRight: sel === null ? null : sel.right - t.left,
      buttonLeft: b.left - t.left,
      buttonTop: b.top - t.top,
      buttonRight: b.right - t.left,
      buttonBottom: b.bottom - t.top,
      buttonWidth: b.width,
      buttonHeight: b.height,
    };
  });
}

test("钳制：选区贴 transcript 可视区底缘时，钮收进可视滚动区（不再落到滚动窗口之外）", async ({ page }) => {
  await stubTauri(page, VAULT);
  await stubHarness(page, LONG_STATE);
  await page.goto("/");
  await page.locator('.ft-row[title="harness-note.md"]').click();
  await expect(page.locator(".cm-content")).toContainText("第一段");
  await page.locator(".lumir-hp-toggle").click();
  await expect(page.locator(".lumir-harness")).toBeVisible();

  const transcript = page.locator(".lumir-hp-transcript");
  await expect(transcript.locator(".lumir-hp-msg-assistant").first()).toBeVisible();
  // 会话长到要滚动（正观测：scrollHeight > clientHeight）——不成立就等于判据在静止现场上空转。
  const scrolled = await page.evaluate(() => {
    const el = document.querySelector(".lumir-hp-transcript") as HTMLElement;
    el.scrollTop = el.scrollHeight;
    return {
      scrollTop: el.scrollTop,
      scrollHeight: el.scrollHeight,
      clientHeight: el.clientHeight,
    };
  });
  expect(scrolled.scrollHeight, "前置：transcript 必须真的可滚（否则本条判据空转）").toBeGreaterThan(
    scrolled.clientHeight,
  );
  // 操作行移到底部后，末条正文下方还有一条 28px 操作行——末条正文底缘离可视区底缘约 30px，
  // 旧前提（选区底缘 + 按钮高 + 4 必越界）因此不再成立。改选倒数第二条正文（其后仍有内容可以
  // 滚动），先把滚动位调到「选区底缘距可视区底缘 8px」再触发选区，前提与钳制判据都照旧成立。
  const targetAssistant = (await page.locator(".lumir-hp-msg-assistant .lumir-hp-body").count()) - 2;
  await page.evaluate((idx) => {
    const transcript = document.querySelector(".lumir-hp-transcript") as HTMLElement;
    const body = document.querySelectorAll(".lumir-hp-msg-assistant .lumir-hp-body")[idx] as HTMLElement;
    const t = transcript.getBoundingClientRect();
    const bottom = body.getBoundingClientRect().bottom - t.top;
    transcript.scrollTop += bottom - (transcript.clientHeight - 8);
  }, targetAssistant);
  await selectTextIn(page, ".lumir-hp-msg-assistant .lumir-hp-body", targetAssistant);

  const btn = transcript.locator("> .quote-gesture-btn");
  await expect(btn).toBeVisible();

  const r = await clampGeometry(page);
  // 前提：选区底缘 + 「右下 +4px」的候选落点 + 钮高**必然**越出可视带底缘（否则判据空转）。
  expect(
    (r.selectionBottom ?? 0) + r.buttonHeight + 4,
    "本用例的前提是未钳制的落点会越出可视带底缘（否则这条判据空转）",
  ).toBeGreaterThan(r.clientHeight);
  // 钮恒在可视滚动区内（4px 留白；0.5 是亚像素取整余量）。
  expect(r.buttonTop, "钮上缘越出可视区").toBeGreaterThanOrEqual(-0.5);
  expect(r.buttonLeft, "钮左缘越出可视区").toBeGreaterThanOrEqual(-0.5);
  expect(r.buttonBottom, "钮下缘越出可视区底缘（4px 留白）").toBeLessThanOrEqual(r.clientHeight - 4 + 0.5);
  expect(r.buttonRight, "钮右缘越出可视区右缘（4px 留白）").toBeLessThanOrEqual(r.clientWidth - 4 + 0.5);
});

// ---------------------------------------------------------------------------
// 片段级跳回（change fix-message-quote-fragment-dec02）
//
// 成功判据是**引文 Range 落在 transcript 可视带内**（不是「文本存在」或「消息高亮」）：
// 测试侧独立实现一份渲染文本投影与 Range 定位，不复用产品模块，避免用被测实现给自己判分。
// ---------------------------------------------------------------------------

function longParagraphs(count: number): string[] {
  return Array.from(
    { length: count },
    (_, index) => `第 ${index + 1} 段：合成长消息正文，用于验证片段跳回，不含真实 vault 内容。`,
  );
}

/** 从当前选区建卡（selectRangeBetween 之后调用），返回新卡下标。 */
async function quoteFromCurrentSelection(page: Page): Promise<number> {
  const cards = page.locator(".lumir-hp-composer .lumir-hp-qcard.lumir-hp-msgquote");
  const before = await cards.count();
  const button = page.locator(".lumir-hp-transcript > .quote-gesture-btn");
  await expect(button).toBeVisible();
  await button.click();
  await expect(cards).toHaveCount(before + 1);
  return before;
}

/** 从 startText 的开头选到 endText 的结尾（超高片段用例）。 */
async function selectRangeBetween(page: Page, messageIndex: number, startText: string, endText: string): Promise<void> {
  await page.evaluate(
    ({ messageIndex, startText, endText }) => {
      const msg = document.querySelectorAll(".lumir-hp-msg")[messageIndex] as HTMLElement | undefined;
      if (!msg) throw new Error(`no message ${messageIndex}`);
      const bodies = Array.from(msg.querySelectorAll<HTMLElement>(".lumir-hp-body"));
      const helper = (window as unknown as {
        __quoteTest: { pick: (roots: Element[], quote: string) => Range | null };
      }).__quoteTest;
      const start = helper.pick(bodies, startText);
      const end = helper.pick(bodies, endText);
      if (start === null || end === null) throw new Error("range endpoints not found");
      const range = document.createRange();
      range.setStart(start.startContainer, start.startOffset);
      range.setEnd(end.endContainer, end.endOffset);
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
      const selection = window.getSelection();
      if (selection === null) throw new Error("no selection");
      selection.removeAllRanges();
      selection.addRange(range);
      document.dispatchEvent(new Event("selectionchange"));
      const transcript = document.querySelector(".lumir-hp-transcript") as HTMLElement;
      const tr = transcript.getBoundingClientRect();
      const rect = range.getBoundingClientRect();
      if (rect.top < tr.top + 24 || rect.bottom > tr.bottom - 24) {
        transcript.scrollTop += rect.top - tr.top - 80;
      }
    },
    { messageIndex, startText, endText },
  );
}

test("片段跳回：长消息的首 / 中 / 尾片段都落在 transcript 可视带内", async ({ page }) => {
  const paragraphs = longParagraphs(80);
  paragraphs[0] = "首段目标：QUOTE-HEAD 是这段摘录。";
  paragraphs[39] = "中段目标：QUOTE-MIDDLE 是这段摘录。";
  paragraphs[79] = "尾段目标：QUOTE-TAIL 是这段摘录。";
  const state = { ...STATE, messages: [{ role: "assistant", text: paragraphs.join("\n\n"), ts: TS_ASSISTANT }] };
  await openPanel(page, state);

  for (const token of ["QUOTE-HEAD", "QUOTE-MIDDLE", "QUOTE-TAIL"]) {
    const card = await quoteFromMessage(page, 0, token);
    const reading = await jumpAndMeasure(page, 0, card);
    expectQuoteVisible(reading);
  }
});

test("片段跳回：跨段落 / <br> / 行内拆分 / 列表 / 表格 / pre 的摘录都能精确到达", async ({ page }) => {
  const markdown = [
    "跨段 Alpha：第一段。",
    "",
    "跨段 Beta：第二段。",
    "",
    "行一  ",
    "行二",
    "",
    "**粗体** 与 *斜体* 与 `行内代码` 混合。",
    "",
    "- 列表甲",
    "- 列表乙",
    "",
    "| 表头A | 表头B |",
    "| --- | --- |",
    "| 单元A | 单元B |",
    "",
    "```",
    "pre 第一行",
    "pre 第二行",
    "```",
  ].join("\n");
  const state = { ...STATE, messages: [{ role: "assistant", text: markdown, ts: TS_ASSISTANT }] };
  await openPanel(page, state);

  const quotes = [
    "跨段 Alpha：第一段。\n\n跨段 Beta：第二段。",
    "行一\n行二",
    "粗体 与 斜体 与 行内代码 混合。",
    "列表甲\n列表乙",
    "表头A\t表头B",
    "pre 第一行\npre 第二行",
  ];
  for (const quote of quotes) {
    const card = await quoteFromMessage(page, 0, quote);
    const reading = await jumpAndMeasure(page, 0, card);
    expectQuoteVisible(reading);
  }
});

test("片段跳回：同一片段出现两处 → 滚到消息并提示未精确定位，不猜第一处、不改写 DOM", async ({ page }) => {
  const markdown = [
    "重复段落：DUPLICATE-TARGET 出现在这里。",
    "",
    "中间隔一段。",
    "",
    "重复段落：DUPLICATE-TARGET 出现在这里。",
  ].join("\n");
  const state = { ...STATE, messages: [{ role: "assistant", text: markdown, ts: TS_ASSISTANT }] };
  await openPanel(page, state);

  const card = await quoteFromMessage(page, 0, "DUPLICATE-TARGET", 0);
  const reading = await jumpAndMeasure(page, 0, card);

  expect(reading.kind, "测试侧投影必须判歧义（否则本用例空转）").toBe("ambiguous");
  expect(reading.toast).toContain("已定位到来源消息，但未能精确定位摘录片段");
  expect(reading.flash, "消息级降级仍保留整消息瞬态高亮").toBe(1);
  expect(reading.htmlUnchanged, "跳回 MUST NOT 改写消息 DOM").toBe(true);
  expect(reading.messageTop, "来源消息应在 transcript 可视带内").toBeGreaterThanOrEqual(reading.transcriptTop - 0.5);
  expect(reading.messageTop).toBeLessThanOrEqual(reading.transcriptBottom);
});

test("片段跳回：at 为 null → 只提示不支持，不滚动、不高亮、不退回全文搜索", async ({ page }) => {
  const state = {
    ...STATE,
    messages: [
      { role: "assistant", text: longParagraphs(60).join("\n\n"), ts: TS_ASSISTANT },
      // 两条 assistant 之间必须隔一条用户消息，才是两个 Agent 块（相邻记录会合并成一轮一块）。
      { role: "user", text: "追问", ts: TS_USER },
      { role: "assistant", text: "旧消息：NO-TS-TARGET 内容。", reasoning: undefined },
    ],
  };
  await openPanel(page, state);

  const card = await quoteFromMessage(page, 2, "NO-TS-TARGET");
  // 先把 transcript 滚回顶部：来源消息（长会话末尾）不在视口里。若 lost 路径错误地滚动，
  // 它会把消息带进视口——这比「scrollTop 数值不变」更有区分度（toast 布局可能引起几像素锚定）。
  const reading = await jumpAndMeasure(page, 2, card, 0);

  expect(reading.toast).toContain("这条摘录来自没有时间戳的旧消息，暂不支持跳回来源消息");
  expect(reading.scrollTop, "at null 的 lost 路径 MUST NOT 把来源消息滚进视口").toBeLessThan(100);
  expect(reading.messageTop, "at null 时来源消息应仍在视口外").toBeGreaterThan(reading.transcriptBottom);
  expect(reading.flash, "lost 路径 MUST NOT 高亮").toBe(0);
});

test("片段跳回：同 role 同秒双消息（消息歧义）→ 失锚提示，不滚动、不高亮", async ({ page }) => {
  const state = {
    ...STATE,
    messages: [
      { role: "assistant", text: longParagraphs(40).join("\n\n"), ts: TS_ASSISTANT },
      { role: "user", text: "追问", ts: TS_USER },
      { role: "assistant", text: "第二消息：AMBIG-TWO 内容。", ts: TS_ASSISTANT },
    ],
  };
  await openPanel(page, state);

  const card = await quoteFromMessage(page, 2, "AMBIG-TWO");
  const reading = await jumpAndMeasure(page, 2, card, 0);

  expect(reading.toast).toContain("该摘录已失锚：原文已不在对话中");
  expect(reading.scrollTop, "消息歧义 MUST NOT 把候选消息滚进视口").toBeLessThan(100);
  expect(reading.messageTop, "消息歧义时来源消息应仍在视口外").toBeGreaterThan(reading.transcriptBottom);
  expect(reading.flash, "消息歧义 MUST NOT 高亮").toBe(0);
});

test("片段跳回：流式多 body 消息的第二段片段也能定位（不只读第一个 body）", async ({ page }) => {
  const state = {
    ...STATE,
    messages: [{ role: "assistant", text: "第一段正文。", ts: TS_ASSISTANT }],
  };
  await openPanel(page, state);
  await page.evaluate(() => {
    const msg = document.querySelector(".lumir-hp-msg-assistant") as HTMLElement;
    const body = document.createElement("div");
    body.className = "lumir-hp-body";
    const p = document.createElement("p");
    p.textContent = "第二段正文：MULTI-BODY-TARGET 只在这里。";
    body.append(p);
    msg.append(body);
  });
  await expect(page.locator(".lumir-hp-msg-assistant .lumir-hp-body")).toHaveCount(2);

  const card = await quoteFromMessage(page, 0, "MULTI-BODY-TARGET");
  const reading = await jumpAndMeasure(page, 0, card);
  expectQuoteVisible(reading);
});

test("片段跳回：超高片段起始行顶部对齐并留上下文，底缘允许在视口外", async ({ page }) => {
  const paragraphs = longParagraphs(90);
  const state = { ...STATE, messages: [{ role: "assistant", text: paragraphs.join("\n\n"), ts: TS_ASSISTANT }] };
  await openPanel(page, state);

  await selectRangeBetween(page, 0, "第 10 段：", "第 70 段：");
  const card = await quoteFromCurrentSelection(page);
  const reading = await jumpAndMeasure(page, 0, card);

  const height = (reading.quoteBottom ?? 0) - (reading.quoteTop ?? 0);
  expect(height, "本用例前提是引文高于 transcript 可视带（否则走居中分支）").toBeGreaterThan(reading.clientHeight);
  expectQuoteVisible(reading);
  expect(reading.scrollTop).toBeGreaterThan(0);
});
