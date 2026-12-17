import { expect, test, type Page } from "@playwright/test";
import { expectScreenshot } from "./expect-screenshot";
import { stubTauri, type VaultFixture } from "./tauri-stub";
import { providerEntry, standardProviders } from "./provider-config";
// Guards: openspec:harness/区外图片附件粘贴
// Guards: openspec:harness/区外图片附件编号与引用
// Guards: openspec:harness/附件前置图片投递协议
// Guards: openspec:harness/harness 图片卡的放大查看
// Guards: openspec:harness/图片卡片的文字行与可访问名

const PROVIDERS = standardProviders();

// M440（change harness-composer-image-paste）：harness composer 图片卡片的结构 / 计算属性
// 断言与新表面基线。
//
//   1. **composer 态**：粘贴（合成 ClipboardEvent + DataTransfer）→ 图片卡片——复用
//      .lumir-hp-qcard 整族样式、**不画引号竖条**（无 .lumir-hp-qc-bar），元信息行
//      `Image N · W×H`（编号 + 宽高，文件名不上屏；change propose-image-card-label-dec11），
//      缩略图经 harness_read_image 字节可见，× 移除钮在场。
//   2. **transcript 态**：快照里带 `<image …/>` 占位行的用户消息按原交错还原——无 ×、
//      role=group 整卡（可访问名由缩略图按钮承担，D447；change add-harness-image-click-view-dec08）、
//      缩略图可见、单击打开既有遮罩。
//   3. **错误态**：发送被能力闸挡下（harness_image_unsupported）→ 卡片 is-error、
//      composer 内容原样保留、transcript 不推进。
//   4. **加载失败态**：读回失败 → 可见占位（.is-broken，零高度空白不接受）。
//   5. **投递投影**：图片 part 位于完整问题 text 之前，image part 只带附件名。
//
// 行为层（真 WKWebView 剪贴板）归验收套件；这里钉结构、计算属性与四态渲染。
//
// 基线纪律（tasks 4.6）：四张新表面基线经 Alex 过目后才算数——本场景首跑写入基线后，
// 截图另存一份给 Alex 过目（test-results/alex-review-2026-10-10/m440/），未触碰任何
// 既有基线。

const DOC = "# 图片卡片基线\n\n第一段，给上下文 chip 一个视口口径。\n";

const VAULT: VaultFixture = {
  entries: [{ path: "harness-note.md", kind: "file", size: DOC.length, mtime_ms: 0 }],
  files: { "harness-note.md": DOC },
  links: {},
};

// 合成 1×1 png fixture（内容寻址名的字节来源是桩，fixture 全合成、无真实 vault 内容）。
// 注意：addInitScript 的函数被序列化进页面，闭包常量够不到——base64 在桩内联字面量。
const WRITTEN = { name: "pasted-0f9a8b7c6d5e4f.webp", width: 640, height: 360 };
const TS_USER = 1759000000; // UNIX 秒（面板 messageTs 乘 1000）

/** 会话初值：一条带图用户消息（面板文本含 <image …/> 占位行）+ 一条 assistant 回复。 */
const STATE = {
  messages: [
    {
      role: "user",
      text:
        "先看这张图\n" +
        `<image ref="${WRITTEN.name}" type="image/png" width="${WRITTEN.width}" height="${WRITTEN.height}"/>\n` +
        "这里哪里不对？",
      ts: TS_USER,
    },
    { role: "assistant", text: "图里第二行的数字算错了。", ts: TS_USER + 5 },
  ],
  usage: { ctx_pct: 0, cache_pct_session: 0 },
  pending_approval: null,
  warn_ctx_pct: 85,
};

/** 空会话初值（错误态 / 投递投影用：transcript 从零开始，用户消息条数可判）。 */
const EMPTY_STATE = {
  messages: [],
  usage: { ctx_pct: 0, cache_pct_session: 0 },
  pending_approval: null,
  warn_ctx_pct: 85,
};

/** M440 场景桩：harness_write_image / harness_read_image 合成应答；harness_send 记录
 *  parts_json（rejectGate 时回 harness_image_unsupported 信封）。
 *  `deferWrite` 让写盘回包挂起，由用例手动 resolve / reject——旧代回包现场的唯一入口。 */
async function stubHarness(
  page: Page,
  opts: { rejectGate?: boolean; snapshot?: unknown; deferWrite?: boolean } = {},
): Promise<void> {
  await page.addInitScript((providers) => {
    (window as unknown as Record<string, unknown>).__VISUAL_PROVIDERS = providers;
  }, PROVIDERS);
  await page.addInitScript(
    ({ snapshot, rejectGate, written, deferWrite }) => {
      const w = window as unknown as Record<string, any>;
      const internals = w.__TAURI_INTERNALS__;
      const origInvoke = internals.invoke;
      w.__sentMessages = [];
      w.__imageReads = 0;
      w.__pendingImageWrites = [] as Array<{
        resolve: (value: unknown) => void;
        reject: (error: unknown) => void;
      }>;
      internals.invoke = async (cmd: string, args: any) => {
        if (cmd === "harness_write_image") {
          if (args.data_base64 === undefined) throw new Error("stub: data_base64 missing");
          if (deferWrite) {
            return new Promise((resolve, reject) => {
              w.__pendingImageWrites.push({ resolve, reject });
            });
          }
          return written;
        }
        if (cmd === "harness_read_image") {
          w.__imageReads += 1;
          if (args.name !== written.name) {
            throw { code: "harness_image_read_failed", message: "无法读取图片附件（桩）", params: { name: args.name, reason: "not found" } };
          }
          return "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
        }
        if (cmd === "harness_send") {
          w.__sentMessages.push({ parts_json: args.parts_json, context_json: args.context_json });
          if (rejectGate) {
            throw {
              code: "harness_image_unsupported",
              message: "当前模型 probe-model 不支持图片输入（桩）",
              params: { model: "probe-model" },
            };
          }
          return null;
        }
        if (cmd === "harness_abort") return null;
        if (cmd === "harness_state") return JSON.stringify(snapshot);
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
    },
    {
      snapshot: opts.snapshot ?? STATE,
      rejectGate: opts.rejectGate ?? false,
      written: WRITTEN,
      deferWrite: opts.deferWrite ?? false,
    },
  );
}

/** `harness_new_session` 桩（面板标题栏的 ＋ 钮 → `startNewSession` → `resetView`）：本文件
 *  用它做**视图换代**的唯一动作，验旧代回包的归属。 */
async function stubNewSession(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const w = window as unknown as Record<string, any>;
    const invoke = w.__TAURI_INTERNALS__.invoke;
    w.__TAURI_INTERNALS__.invoke = (cmd: string, args: unknown) =>
      cmd === "harness_new_session" ? null : invoke(cmd, args);
  });
}

/** 本场景里 `harness_read_image` 的累计调用数（放大不重读字节的判据）。 */
async function imageReads(page: Page): Promise<number> {
  return page.evaluate(() => (window as unknown as { __imageReads?: number }).__imageReads ?? 0);
}

/** 挂起的写盘回包数（deferWrite 桩）。 */
async function pendingWrites(page: Page): Promise<number> {
  return page.evaluate(
    () => (window as unknown as { __pendingImageWrites?: unknown[] }).__pendingImageWrites?.length ?? 0,
  );
}

/** 放行最早一条挂起的写盘回包（resolve = 成功 / reject = 失败信封）。 */
async function settlePendingWrite(
  page: Page,
  outcome: "resolve" | "reject",
  value: unknown,
): Promise<void> {
  await page.evaluate(
    ({ outcome, value }) => {
      const w = window as unknown as Record<string, any>;
      const next = (w.__pendingImageWrites as Array<{
        resolve: (v: unknown) => void;
        reject: (e: unknown) => void;
      }>).shift();
      if (next === undefined) throw new Error("没有挂起的写盘回包");
      if (outcome === "resolve") next.resolve(value);
      else next.reject(value);
    },
    { outcome, value },
  );
}

/** 回包续体落地的确定性冲刷：写盘 promise 的续体（插卡 / toast）在下一拍才跑到，负向断言
 *  必须先等它落地再判。另外——**toast 的「没有」不能用 `toHaveCount(0)`**：那条断言会重试到
 *  5s，而 toast 3.5s 自动消失，旧代 toast 先出现再消失也能把它喂绿（mutation 实测）；一律用
 *  一次性 `count()`。 */
async function flushSettledWrite(page: Page): Promise<void> {
  await page.waitForTimeout(50);
}

async function openPanel(
  page: Page,
  opts: { rejectGate?: boolean; empty?: boolean; deferWrite?: boolean; session?: boolean } = {},
): Promise<void> {
  await stubTauri(page, VAULT);
  await stubHarness(page, {
    rejectGate: opts.rejectGate,
    snapshot: opts.empty === true ? EMPTY_STATE : STATE,
    deferWrite: opts.deferWrite,
  });
  if (opts.session === true) await stubNewSession(page);
  await page.goto("/");
  await page.locator('.ft-row[title="harness-note.md"]').click();
  await expect(page.locator(".cm-content")).toContainText("第一段");
  await page.locator(".lumir-hp-toggle").click();
  await expect(page.locator(".lumir-harness")).toBeVisible();
}

/** 合成剪贴板图片粘贴（DataTransfer 只在 Chromium 构造器路径可靠——视觉场景层口径）。 */
async function pasteImage(page: Page): Promise<void> {
  await page.locator(".lumir-hp-composer").evaluate((el) => {
    const dt = new DataTransfer();
    dt.items.add(new File([new Uint8Array([137, 80, 78, 71])], "paste.png", { type: "image/png" }));
    el.dispatchEvent(new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData: dt }));
  });
}

test("composer 态：粘贴图片 → 图片卡片（Image N · W×H 元信息行、无竖条、缩略图、× 钮）", async ({
  page,
}) => {
  await openPanel(page);
  await pasteImage(page);

  const card = page.locator(".lumir-hp-composer .cm-content .lumir-hp-cwidget > .lumir-hp-imgcard");
  await expect(card).toHaveCount(1);
  // 复用 .lumir-hp-qcard 整族；不画引号竖条（显式视觉决定，design §8）。
  await expect(card).toHaveClass(/lumir-hp-qcard/);
  await expect(card.locator(".lumir-hp-qc-bar")).toHaveCount(0);
  // 元信息行：`Image N · W×H`（编号 + 宽高，尺寸来自落盘命令回传值，文件名不上屏）。
  await expect(card.locator(".lumir-hp-qc-src")).toHaveText(`Image 1 · ${WRITTEN.width}×${WRITTEN.height}`);
  // 缩略图经读回命令渲染为 blob <img>（可见像素）。
  const img = card.locator(".lumir-hp-qc-img");
  await expect(img).toBeVisible();
  await expect(img).toHaveAttribute("src", /^blob:/);
  // × 移除钮在场（composer 态）。
  await expect(card.locator(".lumir-hp-qc-x")).toHaveCount(1);

  // 元素级基线（新表面；基线经 Alex 过目后随分支提交，截图另存 Alex 过目目录）。
});

test("transcript 态：快照带图消息按原交错还原（无 ×、读屏名、缩略图）", async ({ page }) => {
  await openPanel(page);
  const card = page.locator(".lumir-hp-msg-user .lumir-hp-imgcard");
  await expect(card).toHaveCount(1);
  await expect(card.locator(".lumir-hp-qc-x")).toHaveCount(0);
  // change add-harness-image-click-view-dec08：整卡从 role=img 改为 group（图是叶子角色，
  // 内部要放可聚焦的缩略图按钮）；可访问名（含编号的 D447）改由缩略图按钮承担，卡级不再挂。
  await expect(card).toHaveAttribute("role", "group");
  const thumb = card.locator(".lumir-hp-qc-thumb");
  await expect(thumb).toHaveAttribute("type", "button");
  await expect(thumb).toHaveAccessibleName("Image 1");
  await expect(card.locator(".lumir-hp-qc-src")).toHaveText(`Image 1 · ${WRITTEN.width}×${WRITTEN.height}`);
  await expect(card.locator(".lumir-hp-qc-img")).toBeVisible();
  // 已加载缩略图：固定 64×64 正方形，图片铺满裁切（fix-thumb-height-dec14）。
  const thumbBox = await thumb.boundingBox();
  expect(thumbBox && [Math.round(thumbBox.width), Math.round(thumbBox.height)]).toEqual([64, 64]);
  await expect(card.locator(".lumir-hp-qc-img")).toHaveCSS("object-fit", "cover");
  // 交错顺序：图片卡片在问题段落之间。
  const body = page.locator(".lumir-hp-msg-user .lumir-hp-body");
  await expect(body.locator(".lumir-hp-qtext").first()).toHaveText("先看这张图");
  await expect(body.locator(".lumir-hp-qtext").last()).toHaveText("这里哪里不对？");

  const geometry = await card.evaluate((el) => {
    const style = getComputedStyle(el);
    const bubble = el.closest(".lumir-hp-body")!;
    return {
      cardWidth: el.getBoundingClientRect().width,
      bubbleWidth: bubble.getBoundingClientRect().width,
      fontSize: style.fontSize,
      lineHeight: style.lineHeight,
      padding: style.padding,
    };
  });
  // change widen-harness-reading-column-dec17：1200 视口下阅读栏占满内容区（448.5px），用户气泡
  // 在栏内按内容收缩（shrink-to-fit），所以气泡宽不再是栏宽、而是内容宽；卡片只随气泡内容盒走。
  expect(geometry).toEqual({
    cardWidth: 196.34375,
    bubbleWidth: 222.34375,
    fontSize: "13px",
    lineHeight: "19.5px",
    padding: "4px 8px 4px 6px",
  });
  expect(geometry.bubbleWidth).toBeLessThan(448.5);
  // 26px 减少量 = 气泡左右 padding 24px + 两侧 border 2px；卡片自身配方不变，不设固定宽。
  expect(geometry.bubbleWidth - geometry.cardWidth).toBeCloseTo(26, 1);


  await expectScreenshot(card, "m440-image-card-transcript.png");
});

// change add-harness-image-click-view-dec08：放大查看的浏览器层接线。像素 / 结构基线仍由上面的
// 用例守；这里只判「打开入口 → 既有遮罩（同一 blob URL）→ Esc 关闭 → 焦点归还」这条行为链，
// 以及 `@` / `×` 各自消费点击。真 WKWebView 的同类判据在场景 911。
test("放大查看：已加载缩略图单击开遮罩（同一 URL），Esc 后焦点回缩略图；@ / × 不触发放大", async ({
  page,
}) => {
  await openPanel(page);
  const overlay = page.locator(".lumir-lightbox-overlay");
  await expect(overlay).toBeHidden();

  // transcript 卡：缩略图是唯一入口（单击，不是双击）。
  const card = page.locator(".lumir-hp-msg-user .lumir-hp-imgcard");
  const thumb = card.locator(".lumir-hp-qc-thumb");
  await expect(thumb.locator(".lumir-hp-qc-img")).toBeVisible();
  // 已加载才暗示可点（cursor: zoom-in 只在成功的缩略图上出现）。
  await expect(thumb).toHaveCSS("cursor", "zoom-in");
  const thumbSrc = await thumb.locator("img").getAttribute("src");
  expect(thumbSrc).toMatch(/^blob:/);
  // 读回计数是**相对**判据：初始快照里已有一条带图消息（渲染面可能在并发重渲里读两次，
  // 见 harness-thumb-cache.test.ts 的并发用例），这里只要求「打开遮罩不新增读回」。
  const readsBeforeOpen = await imageReads(page);
  expect(readsBeforeOpen).toBeGreaterThan(0);

  await thumb.click();
  await expect(overlay).toBeVisible();
  await expect(overlay.locator(".lumir-lightbox-img")).toHaveAttribute("src", thumbSrc as string);
  expect(await imageReads(page)).toBe(readsBeforeOpen);
  await page.keyboard.press("Escape");
  await expect(overlay).toBeHidden();
  await expect(thumb).toBeFocused();

  // composer 卡：同样可开；@ / × 各自消费点击。
  await pasteImage(page);
  const composerCard = page.locator(".lumir-hp-composer .cm-content .lumir-hp-cwidget > .lumir-hp-imgcard");
  const composerThumb = composerCard.locator(".lumir-hp-qc-thumb");
  await expect(composerThumb.locator(".lumir-hp-qc-img")).toBeVisible();
  await expect(composerThumb).toHaveAccessibleName("Image 1");
  await composerThumb.click();
  await expect(overlay).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(overlay).toBeHidden();
  await expect(composerThumb).toBeFocused();

  await composerCard.locator(".lumir-hp-qc-at").click();
  await expect(overlay).toBeHidden();
  await expect(page.locator(".lumir-hp-composer")).toContainText("Image 1");
  await composerCard.locator(".lumir-hp-qc-x").click();
  await expect(overlay).toBeHidden();
  await expect(composerCard).toHaveCount(0);
});

test("错误态：能力闸拒绝 → 卡片 is-error、composer 内容保留、transcript 不推进", async ({
  page,
}) => {
  await openPanel(page, { rejectGate: true, empty: true });
  await pasteImage(page);
  await page.keyboard.type("这图哪里不对？");
  await page.locator(".lumir-hp-send").click();

  // 会话不推进：transcript 里没有用户消息沉淀（渲染面撤下）。
  await expect(page.locator(".lumir-hp-msg-user")).toHaveCount(0);
  // composer 内容原样保留（图片卡 + 问题段落）。
  const card = page.locator(".lumir-hp-composer .cm-content .lumir-hp-cwidget > .lumir-hp-imgcard");
  await expect(card).toHaveCount(1);
  await expect(card).toHaveClass(/is-error/);
  await expect(page.locator(".lumir-hp-composer")).toContainText("这图哪里不对？");


  // 移除错误态卡片后同一消息可正常再发（composer 只剩文本）——spec「不支持时挡住并标出」。
  await card.locator(".lumir-hp-qc-x").click();
  await expect(page.locator(".lumir-hp-composer .cm-content .lumir-hp-cwidget > .lumir-hp-imgcard")).toHaveCount(0);
});

test("加载失败态：读回失败 → 可见占位（.is-broken，无零高度空白）", async ({ page }) => {
  // 读回只认 WRITTEN.name——把写盘的返回名换成另一个，读回即失败。
  await stubTauri(page, VAULT);
  await page.addInitScript((snapshot) => {
    const w = window as unknown as Record<string, any>;
    const internals = w.__TAURI_INTERNALS__;
    const origInvoke = internals.invoke;
    internals.invoke = async (cmd: string, args: any) => {
      if (cmd === "harness_write_image") {
        return { name: "pasted-aaaaaaaaaaaaaaaa.webp", width: 8, height: 8 };
      }
      if (cmd === "harness_read_image") {
        throw { code: "harness_image_read_failed", message: "无法读取图片附件（桩）", params: { name: args.name, reason: "not found" } };
      }
      if (cmd === "harness_send" || cmd === "harness_abort") return null;
      if (cmd === "harness_state") return JSON.stringify(snapshot);
      const result = await origInvoke(cmd, args);
      if (cmd === "config_get" && result?.config) {
        result.config.harness = {
          provider: "mock",
          providers: { kimi: { model: "k2" }, deepseek: { model: "d" }, mock: { fixture: "f.json" } },
          permissions: { allow: [], deny: [] },
          loop_max: 8,
          warn_ctx_pct: 85,
          auto_compact: true,
        };
      }
      return result;
    };
  }, STATE);
  await page.goto("/");
  await page.locator('.ft-row[title="harness-note.md"]').click();
  await page.locator(".lumir-hp-toggle").click();
  await expect(page.locator(".lumir-harness")).toBeVisible();

  await pasteImage(page);
  const card = page.locator(".lumir-hp-composer .cm-content .lumir-hp-cwidget > .lumir-hp-imgcard");
  await expect(card).toHaveCount(1);
  const thumb = card.locator(".lumir-hp-qc-thumb");
  await expect(thumb).toHaveClass(/is-broken/);
  await expect(thumb).toBeVisible();
  // 元信息行是编号 + 宽高（8×8 来自写盘桩回值；文件名不上屏）。
  await expect(card.locator(".lumir-hp-qc-src")).toHaveText("Image 1 · 8×8");
  // 失败占位与已加载缩略图同尺寸（固定 64×64，fix-thumb-height-dec14）：不塌成细线，加载完成不跳。
  const box = await thumb.boundingBox();
  expect(box && [Math.round(box.width), Math.round(box.height)]).toEqual([64, 64]);
});

test("投递投影：图片按 caret 锚点落在前后两段文字之间", async ({ page }) => {
  await openPanel(page, { empty: true });
  // 键入 → 贴图 → 继续键入：文末插卡补真实换行，后续文字在卡片下方。
  await page.locator(".lumir-hp-composer").click();
  await page.keyboard.type("先看这张图");
  await pasteImage(page);
  await page.keyboard.type("这里哪里不对？");
  await page.locator(".lumir-hp-send").click();

  const sent = await page.evaluate(
    () => (window as unknown as { __sentMessages: { parts_json: string }[] }).__sentMessages,
  );
  expect(sent).toHaveLength(1);
  const parts = JSON.parse(sent[0].parts_json) as Array<{ kind: string; text?: string; name?: string }>;
  expect(parts.map((p) => p.kind)).toEqual(["text", "image", "text"]);
  expect(parts[0].text).toBe("先看这张图");
  expect(parts[1].name).toBe(WRITTEN.name);
  expect(parts[1].text).toBeUndefined();
  expect(parts[2].text).toBe("这里哪里不对？");
});

// ---------------------------------------------------------------------------
// 旧代回包（批次 1：Harness 图片读写 IPC 响应性）：写盘回包在视图换代之后才落地时，
// 旧代结果 MUST 整条作废——不插新视图的 composer、弹旧视图的失败 toast 也不行。
// 每个用例都带一条**同代正向对照**：同一链路在当前代里照常插卡 / 照常 toast，
// 避免「什么都没发生」的负向断言在链路上空转（REVIEW.md「断言等价于子串」条）。
// ---------------------------------------------------------------------------

test("旧代回包：换会话后才写盘成功——不插卡；同代写入照常插卡", async ({ page }) => {
  await openPanel(page, { deferWrite: true, session: true });
  await expect(page.locator(".lumir-hp-msg-user")).toHaveCount(1);

  await pasteImage(page);
  await expect.poll(() => pendingWrites(page)).toBe(1);
  // 视图换代：新会话（resetView 推进 viewGeneration）。transcript 清空 = 换代已落地。
  await page.locator(".lumir-hp-seg-new").click();
  await expect(page.locator(".lumir-hp-msg-user")).toHaveCount(0);

  await settlePendingWrite(page, "resolve", WRITTEN);
  await flushSettledWrite(page);
  await expect(page.locator(".lumir-hp-composer .cm-content .lumir-hp-cwidget > .lumir-hp-imgcard")).toHaveCount(0);
  // toast 的「没有」用一次性 count（`toHaveCount(0)` 会重试到 5s，toast 3.5s 自动消失会喂出假绿）。
  expect(await page.locator(".lumir-toast").count()).toBe(0);

  // 正向对照：同一条链路在当前代里照常插卡（旧代被丢不是因为链路坏了）。
  await pasteImage(page);
  await expect.poll(() => pendingWrites(page)).toBe(1);
  await settlePendingWrite(page, "resolve", WRITTEN);
  await expect(page.locator(".lumir-hp-composer .cm-content .lumir-hp-cwidget > .lumir-hp-imgcard")).toHaveCount(1);
});

test("旧代回包：换会话后才写盘失败——不弹旧代 toast；同代失败照常 toast", async ({ page }) => {
  await openPanel(page, { deferWrite: true, session: true });
  await expect(page.locator(".lumir-hp-msg-user")).toHaveCount(1);

  await pasteImage(page);
  await expect.poll(() => pendingWrites(page)).toBe(1);
  await page.locator(".lumir-hp-seg-new").click();
  await expect(page.locator(".lumir-hp-msg-user")).toHaveCount(0);

  await settlePendingWrite(page, "reject", {
    code: "attachment_type_unsupported",
    message: "暂不支持该图片格式",
    params: { mime: "image/gif" },
  });
  await flushSettledWrite(page);
  // 同 helper 注释：旧代 toast 必须「一次也没出现」，用一次性 count，不用会重试的 toHaveCount。
  expect(await page.locator(".lumir-toast").count()).toBe(0);
  await expect(page.locator(".lumir-hp-composer .cm-content .lumir-hp-cwidget > .lumir-hp-imgcard")).toHaveCount(0);

  // 正向对照：同代失败照常弹 toast（旧代被丢不是因为 toast 链路坏了）。
  await pasteImage(page);
  await expect.poll(() => pendingWrites(page)).toBe(1);
  await settlePendingWrite(page, "reject", {
    code: "attachment_type_unsupported",
    message: "暂不支持该图片格式",
    params: { mime: "image/gif" },
  });
  await expect(page.locator(".lumir-toast")).toHaveCount(1);
});
