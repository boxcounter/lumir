// change add-eink-error-markers-dec11：错误态的非色彩标记（三主题）与错误提示条的语气 / 停留。
//
// 判据分层：纯逻辑（时长映射 / 播报档 / 关闭钮判据 / 收起次序）在 tests/unit/toast-stack.test.ts；设置面板的
// 标记与「保存被挡 / 写盘失败」指引在 m734-settings-panel.spec.ts 末尾；本文件判**真 DOM 的计算样式与行为**
//（chromium，结构层，CI 照跑；另有 harness 错误行与 error 提示条三主题各一张像素基线，lead 2026-12-12
// 按 Alex 授权代为过目后新建——像素层只在本地 gate.sh visual 比对）：
//   - harness 错误行：3px 左条 / 600 / ✕；之后又追加了用户消息时标记仍在（不依赖位于末尾）；同文案只一行一个 ✕；
//   - error 提示条：✕ 节点 + 提示条**内部**竖条（不用外缘 border、不用 box-shadow）+ 关闭钮（读屏名取文案表）
//     + role="alert"；7 秒在场、8 秒后移除（假时钟）；关闭钮 / Escape 提前关并取消计时；普通提示条不带这些；
//   - 文件树重命名非法名、崩溃备份横幅、退出确认失败行、图片卡错态：同一组标记（后三者用合成节点直接读真样式表）。
// 每条正向断言配同屏反向观测（REVIEW.md「断言等价于子串」条）。真机 WKWebView 归 scripts/acceptance/scenarios/。

import { expect, test, type Page } from "@playwright/test";
import { DEMO_VAULT, stubTauri, type VaultListRow } from "./tauri-stub";
import { expectScreenshot } from "./expect-screenshot";
// Guards: openspec:ui-design-system/错误态的非色彩标记
// Guards: openspec:ui-design-system/错误提示条的语气与停留
// Guards: openspec:harness/错误行的非色彩可辨认
const THEMES = ["light", "dark", "eink"] as const;
type Theme = (typeof THEMES)[number];

const REGISTRY: VaultListRow[] = [
  { id: "vault-gone", path: "/Volumes/ext/gone", name: "gone", available: false, last_opened_at: null, tab_count: 0 },
  { id: "fixture-vault", path: "/Users/alex/demo-vault", name: "demo-vault", available: true, last_opened_at: 1757000002000, tab_count: 2 },
  { id: "fixture-vault-b", path: "/Users/alex/notes-vault", name: "notes-vault", available: true, last_opened_at: 1757000001000, tab_count: 0 },
];

interface Readout {
  borderLeftWidth: string;
  borderLeftStyle: string;
  borderLeftColor: string;
  borderBottomWidth: string;
  boxShadow: string;
  fontWeight: string;
  before: string;
  color: string;
}

async function readout(page: Page, selector: string): Promise<Readout> {
  return page.evaluate((sel) => {
    const el = document.querySelector<HTMLElement>(sel);
    if (el === null) throw new Error("找不到元素：" + sel);
    const style = getComputedStyle(el);
    return {
      borderLeftWidth: style.borderLeftWidth,
      borderLeftStyle: style.borderLeftStyle,
      borderLeftColor: style.borderLeftColor,
      borderBottomWidth: style.borderBottomWidth,
      boxShadow: style.boxShadow,
      fontWeight: style.fontWeight,
      before: getComputedStyle(el, "::before").content,
      color: style.color,
    };
  }, selector);
}

async function setTheme(page: Page, theme: Theme): Promise<void> {
  await page.evaluate((value) => {
    document.documentElement.dataset.theme = value;
  }, theme);
}

async function dangerColor(page: Page): Promise<string> {
  return page.evaluate(() => {
    const probe = document.createElement("span");
    probe.style.color = "var(--danger)";
    document.body.append(probe);
    const value = getComputedStyle(probe).color;
    probe.remove();
    return value;
  });
}

function isAchromatic(rgb: string): boolean {
  const match = /rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(rgb);
  return match !== null && match[1] === match[2] && match[2] === match[3];
}

// ---------------------------------------------------------------------------
// harness 错误行
// ---------------------------------------------------------------------------

async function openHarness(page: Page): Promise<void> {
  await stubTauri(page, { ...DEMO_VAULT });
  await page.addInitScript(() => {
    const w = window as unknown as Record<string, any>;
    const invoke = w.__TAURI_INTERNALS__.invoke as (cmd: string, args: unknown) => unknown;
    w.__harnessListeners = [] as number[];
    w.__TAURI_INTERNALS__.invoke = async (cmd: string, args: any) => {
      if (cmd === "harness_state") {
        return JSON.stringify({ messages: [], usage: { ctx_pct: 0, cache_pct_session: 0 }, pending_approval: null, warn_ctx_pct: 85 });
      }
      if (cmd === "harness_list_sessions") return JSON.stringify([]);
      if (cmd === "harness_send") return null;
      const result = await invoke(cmd, args);
      if (cmd === "plugin:event|listen" && args !== null && args.event === "harness:event") {
        (w.__harnessListeners as number[]).push(args.handler as number);
      }
      return result;
    };
    w.__fireHarnessEvent = (payload: unknown) => {
      for (const id of w.__harnessListeners as number[]) {
        w.__TAURI_INTERNALS__.runCallback(id, { event: "harness:event", id, payload });
      }
    };
  });
  await page.goto("/");
  await page.locator('.ft-row[title="README.md"]').click();
  await page.locator(".lumir-hp-toggle").click();
  await expect(page.locator(".lumir-hp-composer .cm-content")).toBeFocused();
  await expect.poll(async () => page.evaluate(() => (window as any).__harnessListeners.length)).toBeGreaterThan(0);
}

const QUOTA_ERROR = { type: "error", code: "harness_http_error", message: "HTTP 429 insufficient_quota：额度已用完（合成）" };

for (const theme of THEMES) {
  test("harness 错误行 / " + theme + "：3px 左条 + 600 + ✕；之后追加用户消息时标记仍在；同文案不堆叠、只一个 ✕", async ({ page }) => {
    await openHarness(page);
    await setTheme(page, theme);
    const danger = await dangerColor(page);
    await page.evaluate((payload) => (window as any).__fireHarnessEvent(payload), QUOTA_ERROR);
    const row = page.locator(".lumir-hp-error");
    await expect(row).toHaveCount(1);
    // 错误之后又有新内容：用户再发一条（乐观气泡追加在错误行之后）。
    const composer = page.locator(".lumir-hp-composer .cm-content");
    await composer.click();
    await page.keyboard.type("换个办法再试一次");
    await page.locator(".lumir-hp-send").click();
    await expect(page.locator(".lumir-hp-msg-user")).toHaveCount(1);
    const notLast = await page.evaluate(() => {
      const error = document.querySelector(".lumir-hp-error")!;
      const user = document.querySelector(".lumir-hp-msg-user")!;
      return (error.compareDocumentPosition(user) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
    });
    expect(notLast, "夹具必须让错误行之后还有内容").toBe(true);
    const marker = await readout(page, ".lumir-hp-error");
    expect(marker.borderLeftWidth).toBe("3px");
    expect(marker.borderLeftStyle).toBe("solid");
    expect(marker.borderLeftColor).toBe(danger);
    expect(marker.fontWeight).toBe("600");
    expect(marker.before).toContain("✕");
    // 反向：同一 transcript 的用户气泡不带这些标记。
    const user = await readout(page, ".lumir-hp-msg-user");
    expect(user.borderLeftWidth === "3px" && user.borderLeftColor === danger).toBe(false);
    expect(user.before).not.toContain("✕");
    // 同文案再报一次：仍只有一行，生成内容只有一个 ✕（文本里没有字形）。
    await page.evaluate((payload) => (window as any).__fireHarnessEvent(payload), QUOTA_ERROR);
    await expect(row).toHaveCount(1);
    expect(((await row.textContent()) ?? "").includes("✕")).toBe(false);
    if (theme === "eink") {
      expect(isAchromatic(marker.color) && isAchromatic(marker.borderLeftColor)).toBe(true);
    } else {
      expect(isAchromatic(danger)).toBe(false);
    }
    await expectScreenshot(page.locator(".lumir-hp-transcript"), "harness-error-row-" + theme + ".png");

    // spec 场景的后半段（评审 r1 P3-5）：助手回复 + 一次失败的工具调用之后，错误行仍带同样的标记，
    // 助手正文不带；工具失败行的 ✕ 图标语义不变。像素基线在这之前截（基线只含错误行 + 用户气泡）。
    // 上面第二次同文案错误把那一轮收掉了（error 是终态），先再发一条开新一轮，流式事件才有落点。
    await composer.click();
    await page.keyboard.type("再试一次");
    await page.locator(".lumir-hp-send").click();
    await expect(page.locator(".lumir-hp-msg-user")).toHaveCount(2);
    const fire = (payload: unknown) => page.evaluate((p) => (window as any).__fireHarnessEvent(p), payload);
    await fire({ type: "text_chunk", text: "收到，我换用本地摘要方式处理。" });
    await fire({ type: "tool_call", name: "vault_read", status: "started", summary: "daily-note.md", call_id: "call_fail_e1" });
    await fire({ type: "tool_call", name: "vault_read", status: "done", summary: "error · not_found: 不存在（合成）", call_id: "call_fail_e1" });
    await fire({ type: "done" });
    const failRow = page.locator(".lumir-hp-tool-row.is-fail");
    await expect(failRow).toHaveCount(1);
    await expect(page.locator(".lumir-hp-msg-assistant")).toHaveCount(1);
    const afterTool = await readout(page, ".lumir-hp-error");
    expect(afterTool.borderLeftWidth).toBe("3px");
    expect(afterTool.fontWeight).toBe("600");
    expect(afterTool.before).toContain("✕");
    const assistant = await readout(page, ".lumir-hp-msg-assistant");
    expect(assistant.borderLeftWidth === "3px" && assistant.borderLeftColor === danger).toBe(false);
    expect(assistant.before).not.toContain("✕");
    // 工具失败行的 ✕ 是 SVG 图标（形状语义不变，取 --danger）；本 change 不给它叠加错误行标记。
    await expect(failRow.locator(".lumir-hp-tool-ic svg")).toHaveCount(1);
    expect((await readout(page, ".lumir-hp-tool-row.is-fail")).borderLeftWidth).not.toBe("3px");
  });
}

// ---------------------------------------------------------------------------
// error 提示条
// ---------------------------------------------------------------------------

/** 打开 vault 浮层并移除一行：vault_remove 失败 → 后端错误信封经 errorText 的失败出口（error 语气）。 */
async function failRemove(page: Page): Promise<void> {
  await page.locator(".ft-vault").click();
  const rows = page.locator(".vault-row-wrap");
  await expect(rows).toHaveCount(3);
  await rows.nth(2).locator(".vault-row-del").click();
  await rows.nth(2).locator(".vault-row-confirm-yes").click();
}

async function bootRemoveFailure(page: Page): Promise<void> {
  await stubTauri(page, {
    ...DEMO_VAULT,
    vaults: REGISTRY.map((row) => ({ ...row })),
    failures: { vault_remove: { code: "vault_remove_failed", message: "移除失败（合成）" } },
  });
  await page.goto("/");
  await expect(page.locator(".ft-row").first()).toBeVisible();
}

for (const theme of THEMES) {
  test("error 提示条 / " + theme + "：✕ 节点 + 内部竖条（非外缘 border / 非阴影）+ 关闭钮 + role=alert", async ({ page }) => {
    await bootRemoveFailure(page);
    await setTheme(page, theme);
    await failRemove(page);
    const toast = page.locator('.lumir-toast[data-tone="error"]');
    await expect(toast).toHaveCount(1);
    await expect(toast).toHaveAttribute("role", "alert");
    await expect(toast.locator(".toast-glyph")).toHaveText("✕");
    await expect(toast.locator(".toast-glyph")).toHaveAttribute("aria-hidden", "true");
    const close = toast.locator(".toast-close");
    await expect(close).toHaveCount(1);
    await expect(close).toHaveAttribute("aria-label", "关闭提示");
    // 可见文本里没有字形（✕ 只在 aria-hidden 节点里；关闭钮的 × 同理），读屏读到的就是失败原因。
    await expect(toast.locator(".toast-glyph + span")).toContainText("移除失败");
    const bar = await page.evaluate(() => {
      const el = document.querySelector<HTMLElement>('.lumir-toast[data-tone="error"]')!;
      const style = getComputedStyle(el);
      const before = getComputedStyle(el, "::before");
      const glyph = el.querySelector<HTMLElement>(".toast-glyph")!.getBoundingClientRect();
      const box = el.getBoundingClientRect();
      return {
        content: before.content,
        width: before.width,
        background: before.backgroundColor,
        marginLeft: before.marginLeft,
        paddingLeft: style.paddingLeft,
        color: style.color,
        borderLeftWidth: style.borderLeftWidth,
        boxShadowTone: style.boxShadow,
        glyphOffset: glyph.left - box.left,
      };
    });
    expect(bar.content).toBe('""');
    expect(bar.width).toBe("4px");
    // 竖条取提示条前景色，画在提示条内部：负外边距小于内边距，起点仍在提示条盒内。
    expect(bar.background).toBe(bar.color);
    expect(parseFloat(bar.paddingLeft) + parseFloat(bar.marginLeft)).toBeGreaterThan(0);
    expect(bar.borderLeftWidth).toBe("0px");
    // 字形在竖条之后（原型：距左缘 22px）。
    expect(bar.glyphOffset).toBeCloseTo(22, 0);
    // 阴影仍是提示条既有的 elevation 档，不因语气改变（与同主题的普通提示条比）。
    const neutralShadow = await page.evaluate(() => {
      const probe = document.createElement("div");
      probe.className = "lumir-toast toast-surface";
      document.body.append(probe);
      const value = getComputedStyle(probe).boxShadow;
      probe.remove();
      return value;
    });
    expect(bar.boxShadowTone).toBe(neutralShadow);
    await expectScreenshot(toast, "toast-error-" + theme + ".png");
  });
}

test("error 提示条停留 8 秒：7 秒在场、8 秒后移除（假时钟）", async ({ page }) => {
  await bootRemoveFailure(page);
  await page.clock.install({ time: new Date("2026-01-01T00:00:00Z") });
  await page.clock.pauseAt(new Date("2026-01-01T00:00:10Z"));
  await failRemove(page);
  const toast = page.locator('.lumir-toast[data-tone="error"]');
  await expect(toast).toHaveCount(1);
  await page.clock.runFor(3600); // 越过普通提示条的 3.5 秒档
  await expect(toast).toHaveCount(1);
  await page.clock.runFor(3400); // 7.0 秒
  await expect(toast).toHaveCount(1);
  await page.clock.runFor(1100); // 8.1 秒
  await expect(toast).toHaveCount(0);
});

/** 记录 8000ms 计时的 id 与被清掉的 id（在假时钟装好之后包一层，showToast 调的是 window.setTimeout）。 */
async function spyTimers(page: Page): Promise<void> {
  await page.evaluate(() => {
    const w = window as unknown as Record<string, any>;
    w.__armed8000 = [] as number[];
    w.__cleared = [] as number[];
    const set = window.setTimeout.bind(window);
    const clear = window.clearTimeout.bind(window);
    (window as any).setTimeout = (fn: TimerHandler, ms?: number, ...rest: unknown[]) => {
      const id = set(fn, ms, ...rest);
      if (ms === 8000) w.__armed8000.push(id);
      return id;
    };
    (window as any).clearTimeout = (id?: number) => {
      if (id !== undefined) w.__cleared.push(id);
      clear(id);
    };
  });
}

test("error 提示条：关闭钮提前关闭并取消计时；焦点在条内按 Escape 同样关闭并取消计时", async ({ page }) => {
  await bootRemoveFailure(page);
  await page.clock.install({ time: new Date("2026-01-01T00:00:00Z") });
  await page.clock.pauseAt(new Date("2026-01-01T00:00:10Z"));
  await spyTimers(page);
  await failRemove(page);
  const toast = page.locator('.lumir-toast[data-tone="error"]');
  await expect(toast).toHaveCount(1);
  await page.clock.runFor(2000);
  await toast.locator(".toast-close").click();
  await expect(toast).toHaveCount(0);
  const afterClick = await page.evaluate(() => {
    const w = window as unknown as Record<string, any>;
    return { armed: w.__armed8000 as number[], cleared: w.__cleared as number[] };
  });
  expect(afterClick.armed.length, "夹具必须起过一次 8 秒计时").toBeGreaterThan(0);
  expect(afterClick.cleared, "关闭后该条的计时必须被取消").toContain(afterClick.armed[afterClick.armed.length - 1]);

  // Escape：焦点落在关闭钮上（Tab 可达的原生按钮）再按 Escape。
  await page.keyboard.press("Escape");
  await failRemove(page);
  await expect(toast).toHaveCount(1);
  await toast.locator(".toast-close").focus();
  await page.keyboard.press("Escape");
  await expect(toast).toHaveCount(0);
  const afterEscape = await page.evaluate(() => {
    const w = window as unknown as Record<string, any>;
    return { armed: w.__armed8000 as number[], cleared: w.__cleared as number[] };
  });
  expect(afterEscape.cleared).toContain(afterEscape.armed[afterEscape.armed.length - 1]);
  // 计时被取消：之后再走 10 秒也不会有任何回调去动已移除的元素（这里观测「没有异常 + 堆叠为空」）。
  await page.clock.runFor(10000);
  await expect(page.locator(".lumir-toast")).toHaveCount(0);
});

test("普通提示条不变：带动作的「已从列表移除」不带 ✕ / 竖条 / 关闭钮 / role，8 秒档照旧", async ({ page }) => {
  await stubTauri(page, { ...DEMO_VAULT, vaults: REGISTRY.map((row) => ({ ...row })) });
  await page.goto("/");
  await expect(page.locator(".ft-row").first()).toBeVisible();
  await page.clock.install({ time: new Date("2026-01-01T00:00:00Z") });
  await page.clock.pauseAt(new Date("2026-01-01T00:00:10Z"));
  await failRemove(page);
  const toast = page.locator(".lumir-toast");
  await expect(toast).toHaveCount(1);
  await expect(toast).not.toHaveAttribute("data-tone", /.*/);
  await expect(toast).not.toHaveAttribute("role", /.*/);
  await expect(toast.locator(".toast-glyph")).toHaveCount(0);
  await expect(toast.locator(".toast-close")).toHaveCount(0);
  const before = await page.evaluate(() => getComputedStyle(document.querySelector(".lumir-toast")!, "::before").content);
  expect(before).toBe("none");
  await page.clock.runFor(7900);
  await expect(toast).toHaveCount(1);
  await page.clock.runFor(200);
  await expect(toast).toHaveCount(0);
});

// ---------------------------------------------------------------------------
// 其余错误呈现面
// ---------------------------------------------------------------------------

async function openRenameInvalid(page: Page): Promise<void> {
  await stubTauri(page, { ...DEMO_VAULT });
  await page.goto("/");
  await page.locator('.ft-row[title="README.md"]').click({ button: "right" });
  await page.locator(".ft-menu .ft-menu-item", { hasText: "重命名…" }).click();
  await expect(page.locator(".ft-edit")).toBeVisible();
}

for (const theme of THEMES) {
  test("文件树重命名非法名 / " + theme + "：错误句 3px 左条 + 600 + ✕，输入框底边 2px 观感；合法时都不画", async ({ page }) => {
    await openRenameInvalid(page);
    await setTheme(page, theme);
    const input = page.locator(".ft-edit");
    // 反向先行：合法名时错误句为空、不画条与字形，输入框底边 1px。
    const valid = await readout(page, ".ft-edit-error");
    expect(valid.borderLeftWidth).toBe("0px");
    expect(valid.before).toBe("none");
    expect((await readout(page, ".ft-edit")).borderBottomWidth).toBe("1px");
    expect((await readout(page, ".ft-edit")).boxShadow).toBe("none");
    await input.fill("a/b");
    await expect(input).toHaveAttribute("aria-invalid", "true");
    const danger = await dangerColor(page);
    const error = await readout(page, ".ft-edit-error");
    expect(error.borderLeftWidth).toBe("3px");
    expect(error.borderLeftColor).toBe(danger);
    expect(error.fontWeight).toBe("600");
    expect(error.before).toContain("✕");
    const invalidInput = await readout(page, ".ft-edit");
    // 2px 观感 = 1px border-bottom + 向内 1px 的 inset 描边：不改 border-width，避免状态切换时
    // 输入框 / 行高跳 1px（fix-eink-focus-shift-dec16）。
    expect(invalidInput.borderBottomWidth).toBe("1px");
    expect(invalidInput.boxShadow).toContain("inset");
    expect(invalidInput.boxShadow).toContain(danger);
  });
}

for (const theme of THEMES) {
  test("崩溃备份横幅 / 退出确认失败行 / 图片卡错态 / " + theme + "：合成节点读真样式表", async ({ page }) => {
    await stubTauri(page, { ...DEMO_VAULT });
    await page.goto("/");
    await expect(page.locator(".ft-row").first()).toBeVisible();
    await setTheme(page, theme);
    await page.evaluate(() => {
      const host = document.createElement("div");
      host.id = "marker-host";
      host.innerHTML =
        '<section class="recovery-banner"><div class="recovery-banner-segment"><span>备份失败（合成）</span><button class="recovery-banner-action">重试</button></div></section>' +
        '<p class="lumir-quit-status" data-tone="error">保存失败（合成）</p>' +
        '<p class="lumir-quit-status" data-tone="muted">保存中（合成）</p>' +
        '<p class="lumir-quit-status" data-tone="error"></p>' +
        '<div class="lumir-hp-qcard lumir-hp-imgcard is-error">x</div>' +
        '<div class="lumir-hp-qcard lumir-hp-imgcard">y</div>';
      document.body.append(host);
    });
    const danger = await dangerColor(page);
    const banner = await readout(page, "#marker-host .recovery-banner");
    expect(banner.borderLeftWidth).toBe("5px");
    expect(banner.borderLeftColor).toBe(danger);
    expect(banner.borderBottomWidth).toBe("1px");
    expect((await readout(page, "#marker-host .recovery-banner-segment > span")).before).toContain("✕");
    const quit = await readout(page, '#marker-host .lumir-quit-status[data-tone="error"]');
    expect(quit.before).toContain("✕");
    expect(quit.fontWeight).toBe("600");
    const muted = await readout(page, '#marker-host .lumir-quit-status[data-tone="muted"]');
    expect(muted.before).toBe("none");
    expect(muted.fontWeight).not.toBe("600");
    // 空的失败行（无文案占位）不画字形。
    expect((await readout(page, '#marker-host .lumir-quit-status[data-tone="error"]:empty')).before).toBe("none");
    const errCard = await readout(page, "#marker-host .lumir-hp-imgcard.is-error");
    const okCard = await readout(page, "#marker-host .lumir-hp-imgcard:not(.is-error)");
    expect(okCard.borderLeftWidth).toBe("1px");
    expect(errCard.borderLeftWidth).toBe(okCard.borderLeftWidth);
    expect(errCard.borderLeftColor).toBe(danger);
    expect(errCard.boxShadow).toContain("inset");
    expect(errCard.boxShadow).toContain("0px 0px 0px 1px");
    expect(errCard.boxShadow).toContain(danger);
    expect(okCard.boxShadow).not.toContain("inset");
  });
}
