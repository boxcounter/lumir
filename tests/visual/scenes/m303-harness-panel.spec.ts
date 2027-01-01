import { expect, test, type Page } from "@playwright/test";
import { expectScreenshot } from "./expect-screenshot";
import { stubTauri, type VaultFixture } from "./tauri-stub";
// Guards: openspec:pane-layout/harness pane
// Guards: openspec:harness/对话面板
// Guards: openspec:ui-design-system/滚动条分档与滚动容器注册表
// Guards: openspec:harness/显式 Skill 加载痕迹
// Guards: openspec:harness/上下文用量显示与触顶处理

// M303 对话面板（change add-harness-probe）的表面基线；M346/HP1（change
// move-harness-to-pane-chat-frame）改写为 pane 口径：
//
//   1. **面板是 pane 内容件**——⌘⇧A/toggle 自动分栏（harness:文档 = 1:1），面板挂进旁侧
//      pane 的挂载元素；dock 列（--layout-dock-w / .dock-open）已移除，骨架回到两列。
//   2. **面板无头部栏**——会话身份（名下拉 + 新建会话钮）在标题栏 harness 段（.lumir-hp-seg），
//      段宽与 pane 比分宽、与分隔条对齐；ctx% 读数随头部栏退场（M347 已迁入 composer 控制行，
//      M351 图标化发送钮：钮面 SVG glyph，文案在 title/aria-label）。
//   3. **标题栏右簇**——产品标识块在 traffic 灯区内（系统按钮旁）；双 pane 时 harness
//      toggle 钮隐藏（退让条款），⌘⇧A 照走。
//   4. 行为层（发送、工具循环、批准闸）不在这里——归验收套件场景 70–77（真机 WKWebView
//      + mock provider）；这里只钉结构、在场性与像素锚。
//
// 面板打开是纯前端路径（装配层 split + attachTo），不触后端 invoke，stub 环境下即可展开。

const DOC = "# 面板基线笔记\n\n第一段，给上下文 chip 一个视口口径。\n";
const DOC_TWO = "# 第二份笔记\n\n切换文档后 chip 必须跟着换读数。\n";

const VAULT: VaultFixture = {
  entries: [{ path: "harness-note.md", kind: "file", size: DOC.length, mtime_ms: 0 }],
  files: { "harness-note.md": DOC },
  links: {},
};

/** 两份文档的 vault：只给「chip 随文档切换刷新」用——整页基线那两条仍用单文件 VAULT，
 *  否则左栏多一行会让 `harness-panel-open.png` 这条整页基线无故变红（假回归）。 */
const VAULT_TWO: VaultFixture = {
  entries: [
    { path: "harness-note.md", kind: "file", size: DOC.length, mtime_ms: 0 },
    { path: "harness-two.md", kind: "file", size: DOC_TWO.length, mtime_ms: 0 },
  ],
  files: { "harness-note.md": DOC, "harness-two.md": DOC_TWO },
  links: {},
};

/** `harness_state` 的零态桩：与 Rust `StateSnapshot::empty` 同形（session.rs：messages 空、
 *  usage 零值、pending_approval null、warn_ctx_pct 85）。真后端对新会话返回的就是这份；
 * 通用 stub 不认识 harness_* 命令，不补这条桩 transcript 会停在未初始化态——那不是用户看到
 * 的空会话形态（HP1 起用量读数随头部栏退场，本条桩只为 messages 空态服务）。
 * M406 起补两条会话清单桩：harness_list_sessions 返回两份合成留存（浮层只列历史会话），
 * harness_delete_session 记录参数并成功返回（行内删除的确认路径）。 */
async function stubHarnessState(
  page: Page,
  sessions: Array<{ session_id: string; first_user_text: string; ts: number }> = [
    { session_id: "s1759912345678-k3x9ab", first_user_text: "帮我整理这份笔记", ts: 1759912345 },
    { session_id: "s1759912000000-a1b2c3", first_user_text: "旧会话草稿", ts: 1759912000 },
  ],
  messages: Array<Record<string, unknown>> = [],
): Promise<void> {
  await page.addInitScript(
    ({ rows, panelMessages }) => {
      const w = window as unknown as Record<string, any>;
      const invoke = w.__TAURI_INTERNALS__.invoke as (cmd: string, args: unknown) => unknown;
      w.__deletedSessions = [] as string[];
      w.__TAURI_INTERNALS__.invoke = async (cmd: string, args: any) => {
        if (cmd === "harness_state") {
          return JSON.stringify({
            messages: panelMessages,
            usage: { ctx_pct: 0, cache_pct_session: 0 },
            pending_approval: null,
            warn_ctx_pct: 85,
          });
        }
        if (cmd === "harness_list_sessions") return JSON.stringify(rows);
        if (cmd === "harness_delete_session") {
          w.__deletedSessions.push(args.session_id as string);
          return null;
        }
        // 新建会话的成功桩（M350 的幂等语义由 Rust 单测钉住；本层只判界面后果）。
        if (cmd === "harness_new_session") return null;
        return invoke(cmd, args);
      };
    },
    { rows: sessions, panelMessages: messages },
  );
}

test("Harness 面板：pane 口径展开态结构 + 标题栏元素级基线", async ({ page }) => {
  await stubTauri(page, VAULT);
  await stubHarnessState(page);
  await page.goto("/");

  await page.locator('.ft-row[title="harness-note.md"]').click();
  await expect(page.locator('.editor-pane:not(:has(.lumir-harness)) .cm-content')).toContainText("第一段");

  const panel = page.locator(".lumir-harness");
  const toggle = page.locator(".lumir-hp-toggle");
  // 收起态：面板未挂进 DOM（pane 不在场）、toggle 未按下——展开基线的对照起点。
  await expect(panel).toBeHidden();
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  // M370 图标化：钮面是原型同款火花 SVG（可见文字 D326 退场），可读身份 = D327 悬停/读屏名。
  await expect(toggle.locator("svg")).toHaveCount(1);
  await expect(toggle).toHaveAttribute("aria-label", "Harness 面板");
  await expect(toggle).toHaveAttribute("title", "Harness 面板");

  await toggle.click();
  // pane 口径的在场性正观测（像素基线的语义锚——基线里到底有什么，断言行说了算）：
  // 面板挂进**旁侧 pane**（dock 列已移除：骨架两列、无 dock-open 类），harness 段随在场
  // 出现在标题栏（会话名缺省「新会话」+ ＋新会话钮），面板无头部栏（.lumir-hp-head 零残留）。
  await expect(panel).toBeVisible();
  // 面板容器的可访问名与 toggle 同源（D327；change improve-file-open-harness-affordance-nov26）。
  await expect(panel).toHaveAttribute("aria-label", "Harness 面板");
  await expect(toggle).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".lumir-hp-head")).toHaveCount(0);
  await expect(page.locator(".pane-divider")).toBeVisible();
  const shellCols = await page.evaluate(() => {
    const shell = document.querySelector(".app-shell") as HTMLElement;
    return getComputedStyle(shell).gridTemplateColumns.split(" ").length;
  });
  expect(shellCols).toBe(2);
  await expect(page.locator(".app-shell")).not.toHaveClass(/dock-open/);
  // 默认宽度比 harness:文档 = 1:1（Alex 2026-10-10 裁决）——分栏后两个 pane 等宽。
  const panes = await page.locator(".editor-pane-row > .editor-pane").all();
  const paneBoxes = await Promise.all(panes.map((pane) => pane.boundingBox()));
  const widths = paneBoxes.map((box) => box?.width ?? 0);
  expect(widths.length).toBe(2);
  expect(widths[0] / widths[1]).toBeGreaterThan(0.9);
  expect(widths[0] / widths[1]).toBeLessThan(1.1);
  // harness 段：与编辑器标签段同构（会话名 + 新建会话钮；段左缘与分隔条对齐——
  // 这里钉在场与内容，对齐的几何钉在 titlebar-slot-align-jan01 的属性测试里）。
  const seg = page.locator(".lumir-hp-seg");
  await expect(seg).toBeVisible();
  await expect(seg.locator(".lumir-hp-sname")).toHaveText("新会话");
  // M406：新建会话钮图标化——可见文字退场（纯＋glyph），可读身份 = D330 悬停/读屏名。
  const segNew = seg.locator(".lumir-hp-seg-new");
  await expect(segNew).toHaveAttribute("aria-label", "新会话");
  await expect(segNew).toHaveAttribute("title", "新会话");
  await expect(segNew.locator(".lumir-hp-plus")).toHaveCount(1);
  await expect(segNew).not.toContainText("新会话");
  // 双 pane 右簇退让：harness toggle 钮隐藏（标题栏腾给标签段与 harness 段按比分宽）。
  await expect(toggle).toBeHidden();
  // 面板区块：空态提示、chip（视口口径）、composer、发送钮。
  const empty = page.locator(".lumir-hp-empty");
  await expect(empty).toContainText("Harness 面板");
  // change harness-composer-and-tips-dec17：与 content pane 同式的「使用小贴士」，键位字形各自从绑定表派生；
  // change add-harness-new-session-tip-jan01 起为三条（第 3 条新建会话 ⌘⇧N）。
  await expect(empty.locator(".workspace-tips-title")).toHaveText("使用小贴士");
  await expect(empty.locator(".workspace-tips-item")).toHaveCount(3);
  await expect(empty.locator(".workspace-tips-token")).toHaveText(["⇧ ⌘ A", "⇧ ⌘ H", "⇧ ⌘ N"]);
  await expect(empty.locator(".workspace-tips-description").first()).toHaveText("展开或收起。");
  await expect(empty).not.toContainText("摘录到对话");
  await expect(empty).not.toContainText("选中文本");
  await expect(empty).not.toContainText("与当前文档对话");
  await expect(page.locator(".lumir-hp-chip")).toContainText("harness-note.md · 视口");
  // change harness-composer-and-tips-dec17：chip 在 composer 底栏（.lumir-hp-ctl）里，不再是 composerBox 上方独立一行。
  await expect(page.locator(".lumir-hp-ctl > .lumir-hp-chip")).toHaveCount(1);
  await expect(page.locator(".lumir-hp-composer-area > .lumir-hp-chip")).toHaveCount(0);
  await expect(page.locator(".lumir-hp-composer .cm-content")).toBeFocused();
  // M351 图标化：钮面是 SVG glyph，文案落 title/aria-label（D329）。change
  // add-harness-steer-message-dec06 起发送钮**恒为** ↑（MUST NOT 再切 ■ 态）；■ 与脉冲环移到
  // 独立的停止钮 `.lumir-hp-stop`（idle 时 hidden，零像素占位）。
  const send = page.locator(".lumir-hp-send");
  await expect(send).toHaveAttribute("aria-label", "发送");
  await expect(send.locator(".lumir-hp-send-go")).toBeVisible();
  await expect(page.locator(".lumir-hp-stop")).toBeHidden();
  // 产品标识块在 traffic 灯区内（系统按钮旁），双 pane 也不退 modeline（右簇退让只剩 toggle）。
  await expect(
    page.locator(".titlebar-traffic .titlebar-identity"),
  ).toBeVisible();

  // 会话名下拉浮层（M406：只列本 vault 历史会话，「新建会话」动作项退场——新建归首行
  // 加号钮；每行 = 恢复钮 + × 删除钮，删除走行内两步确认）。
  await page.locator(".lumir-hp-session").click();
  const pop = page.locator(".lumir-hp-sesspop");
  await expect(pop).toBeVisible();
  const rows = pop.locator(".lumir-hp-sesspop-row");
  await expect(rows).toHaveCount(2);
  // 行 = 恢复钮（会话名 + 相对时间）+ 删除钮（×，读屏名 D417）；无「新建会话」动作项。
  const firstItem = rows.nth(0).locator(".lumir-hp-sesspop-item");
  await expect(firstItem).toHaveClass(/lumir-hp-sesspop-history/);
  await expect(firstItem.locator(".lumir-hp-sesspop-name")).toHaveText("帮我整理这份笔记");
  await expect(pop.locator(".lumir-hp-sesspop-del")).toHaveCount(2);
  await expect(pop.locator(".lumir-hp-sesspop-del").first()).toHaveAttribute("aria-label", "删除该会话");
  // 行内两步确认：× → 行换确认态（D418 问句 + 删除/取消）；取消还原，确认才删。
  await pop.locator(".lumir-hp-sesspop-del").first().click();
  await expect(rows.nth(0)).toContainText("删除这段会话的本地留存？");
  await rows.nth(0).locator(".lumir-hp-sesspop-confirm-no").click();
  await expect(rows.nth(0).locator(".lumir-hp-sesspop-item")).toHaveCount(1); // 还原
  await pop.locator(".lumir-hp-sesspop-del").first().click();
  await rows.nth(0).locator(".lumir-hp-sesspop-confirm-yes").click();
  await expect(rows).toHaveCount(1); // 删除成功：行移除，剩余一行
  const deleted = await page.evaluate(() => (window as unknown as { __deletedSessions: string[] }).__deletedSessions);
  expect(deleted).toEqual(["s1759912345678-k3x9ab"]);
  // 浮层外交互收起。
  await page.locator(".lumir-hp-transcript").click();
  await expect(pop).toBeHidden();

  // 整页基线：harness 在场态全表面（pane 分栏形态、面板区块、标题栏三段）。
  await expectScreenshot(page, "harness-panel-open.png");

  // 元素级基线：标题栏 = traffic 灯区（含产品标识块）+ 标签段 + harness 段。
  await expectScreenshot(page.locator(".titlebar"), "titlebar-with-harness-toggle.png");

  // 收起（⌘⇧A 命令路径——焦点在浮层交互后已离开面板，命令路径与焦点无关）：pane 收拢、
  // 文档标签不丢、段随退场隐藏。
  await page.keyboard.press("Meta+Shift+A");
  await expect(panel).toBeHidden();
  await expect(page.locator(".lumir-hp-seg")).toBeHidden();
  await expect(page.locator(".pane-divider")).toHaveCount(0);
  await expect(page.locator(".tabstrip .tab")).toContainText(["harness-note.md"]);
  await expect(page.locator('.editor-pane:not(:has(.lumir-harness)) .cm-content')).toContainText("第一段");
  await expect(toggle).toBeVisible();
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
});

test("会话浮层列表滚动条：隐藏档，溢出态下每行 × 不被压住（M660 #1 追加）", async ({ page }) => {
  // 同一缺陷类的第二处（M658 滚动条盘点 P1）：会话浮层的列表行尾是 20×20 ×，行壳右缘
  // 0 留白——overlay 条与钮占同一条带。按 tower 2026-10-24 追加，与 vault 浮层同档（隐藏）。
  // 判据同 mv-vault-switcher 的对应用例：先构造 24 行**确实溢出**，再断言两条通道的声明与
  // 实测占位；滚动能力保留（scrollTop 可推进）是隐藏档不是禁用滚动的正观测。
  const many = Array.from({ length: 24 }, (_, i) => ({
    session_id: `s1759912${String(i).padStart(6, "0")}-m660`,
    first_user_text: `会话 ${i + 1}`,
    ts: 1759912345 - i * 60,
  }));
  await stubTauri(page, VAULT);
  await stubHarnessState(page, many);
  await page.goto("/");
  await page.locator('.ft-row[title="harness-note.md"]').click();
  await expect(page.locator('.editor-pane:not(:has(.lumir-harness)) .cm-content')).toContainText("第一段");
  await page.locator(".lumir-hp-toggle").click();
  await expect(page.locator(".lumir-harness")).toBeVisible();
  await page.locator(".lumir-hp-session").click();
  await expect(page.locator(".lumir-hp-sesspop")).toBeVisible();
  await expect(page.locator(".lumir-hp-sesspop-row")).toHaveCount(24);

  const reading = await page.evaluate(() => {
    const list = document.querySelector<HTMLElement>(".lumir-hp-sesspop-list");
    if (list === null) throw new Error("会话浮层列表不在场");
    const cs = getComputedStyle(list);
    list.scrollTop = list.scrollHeight;
    let webkitDisplay = "";
    const walk = (ruleList: CSSRuleList) => {
      for (const rule of Array.from(ruleList)) {
        const anyRule = rule as unknown as {
          selectorText?: string;
          style?: CSSStyleDeclaration;
          cssRules?: CSSRuleList;
        };
        if (anyRule.cssRules !== undefined) walk(anyRule.cssRules);
        if (anyRule.selectorText === ".lumir-hp-sesspop-list::-webkit-scrollbar") {
          webkitDisplay = anyRule.style?.display ?? "";
        }
      }
    };
    for (const sheet of Array.from(document.styleSheets)) {
      let sheetRules: CSSRuleList;
      try {
        sheetRules = sheet.cssRules;
      } catch {
        continue;
      }
      walk(sheetRules);
    }
    return {
      scrollbarWidth: cs.scrollbarWidth,
      overflowY: cs.overflowY,
      scrollHeight: list.scrollHeight,
      clientHeight: list.clientHeight,
      offsetWidth: list.offsetWidth,
      clientWidth: list.clientWidth,
      scrolledTop: list.scrollTop,
      rows: list.querySelectorAll(".lumir-hp-sesspop-row").length,
      dels: list.querySelectorAll(".lumir-hp-sesspop-del").length,
      webkitDisplay,
    };
  });

  // 区分度前提：列表真的溢出（24 行 × 约 26px > 320px 上限；12 行只有 2px 溢出，不足以判滚动）。
  expect(reading.overflowY).toBe("auto");
  expect(reading.scrollHeight).toBeGreaterThan(reading.clientHeight + 40);
  expect(reading.scrolledTop).toBeGreaterThan(0);
  expect(reading.rows).toBe(24);
  expect(reading.dels).toBe(24);

  // 隐藏档：标准通道 + 经典通道 + 实测零占位。
  expect(reading.scrollbarWidth).toBe("none");
  expect(reading.webkitDisplay).toBe("none");
  expect(reading.offsetWidth - reading.clientWidth).toBe(0);
});

test("上下文 chip 随文档切换刷新（真机场景 98 的下沉面）", async ({ page }) => {
  await stubTauri(page, VAULT_TWO);
  await stubHarnessState(page);
  await page.goto("/");

  await page.locator('.ft-row[title="harness-note.md"]').click();
  await expect(page.locator('.editor-pane:not(:has(.lumir-harness)) .cm-content')).toContainText("第一段");
  await page.locator(".lumir-hp-toggle").click();
  const chip = page.locator(".lumir-hp-chip");
  await expect(chip).toContainText("harness-note.md · 视口");

  // 切到第二份文档：chip 换成新文件（旧现场是「开着文件却停在旧读数 / 无」）
  await page.locator('.ft-row[title="harness-two.md"]').click();
  await expect(page.locator('.editor-pane:not(:has(.lumir-harness)) .cm-content')).toContainText("切换文档后 chip");
  await expect(chip).toContainText("harness-two.md · 视口");
  // 正反双判：旧文件名不得留在 chip 上（只判新值会被「两个都在」的拼接态骗过）
  await expect(chip).not.toContainText("harness-note.md");

  // 切回去同样刷新（不是「只认第一次切换」）
  await page.locator('.ft-row[title="harness-note.md"]').click();
  await expect(page.locator('.editor-pane:not(:has(.lumir-harness)) .cm-content')).toContainText("第一段");
  await expect(chip).toContainText("harness-note.md · 视口");
  await expect(chip).not.toContainText("harness-two.md");
});

test("新会话幂等（界面后果）：连续点击后空态仍在、无错误横幅、两个同名钮守恒", async ({ page }) => {
  // 原真机场景 92 的界面一半：M350 的缺陷是「无会话时点新会话 → 报错 → 再点仍报错」。
  // Rust 侧的状态机由 `harness::tests::new_session_is_idempotent_in_any_idle_state` 钉住；
  // 这里判前端后果——成功调用后没 resetView、或重复点击把错误横幅堆上来，都必须红。
  await stubTauri(page, VAULT);
  await stubHarnessState(page);
  await page.goto("/");

  await page.locator('.ft-row[title="harness-note.md"]').click();
  await expect(page.locator('.editor-pane:not(:has(.lumir-harness)) .cm-content')).toContainText("第一段");
  await page.locator(".lumir-hp-toggle").click();

  const empty = page.locator(".lumir-hp-empty");
  const error = page.locator(".lumir-hp-error");
  const nameButton = page.locator(".lumir-hp-sname");
  const newButton = page.locator(".lumir-hp-seg-new");
  await expect(empty).toContainText("Harness 面板");
  await expect(error).toHaveCount(0);
  // 结构基线：两个同名「新会话」钮（会话名钮 + 新建钮）——「新会话」这个名字恰出现两次。
  await expect(nameButton).toHaveText("新会话");
  await expect(newButton).toHaveAttribute("aria-label", "新会话");

  for (const round of [1, 2]) {
    await newButton.click();
    // 空态仍在（resetView 把视图回空白会话形态，而不是停在「正在重置」或错误现场）
    await expect(empty, `第 ${round} 次点击后空态应仍在`).toContainText("Harness 面板");
    // 无错误横幅（M350 的缺陷形态：D348 错误行出现在 transcript 里）
    await expect(error, `第 ${round} 次点击后不得出现错误横幅`).toHaveCount(0);
    // 两个同名钮结构守恒（改名 / 掉一个都是回归）
    await expect(nameButton, `第 ${round} 次点击后会话名钮应仍是未命名态`).toHaveText("新会话");
    await expect(newButton, `第 ${round} 次点击后新建钮应仍在`).toHaveAttribute("aria-label", "新会话");
  }
});

test("显式 Skill 痕迹行：成功带可见终态词「已加载」，失败带原因（评审 P1-1）", async ({ page }) => {
  // 恢复快照路径的渲染：成功终态词必须是行内可见文本（勾图标 aria-hidden，不承担语义），
  // 失败行保留原因尾注。live 路径的同一终态词由 726 的 AX 断言覆盖，两条路径共用
  // `explicitSkillSuccessTail`（单元测试钉住返回值）。
  await stubTauri(page, VAULT);
  await stubHarnessState(page, undefined, [
    { role: "user", text: "question", ts: 1759912345 },
    {
      role: "tool",
      name: "explicit_skill",
      summary: '{"name":"acc-skill-abc"}',
      status: "done",
      ts: 1759912345,
    },
    {
      role: "tool",
      name: "explicit_skill",
      summary: '{"name":"ghost"}',
      status: "error",
      text: '{"ok":false,"code":"skill_not_found","message":"技能 ghost 不存在"}',
      ts: 1759912345,
    },
  ]);
  await page.goto("/");

  await page.locator('.ft-row[title="harness-note.md"]').click();
  await page.locator(".lumir-hp-toggle").click();
  // 两条工具记录收成一个折叠块：先展开再判行（折叠态行不可见）。
  await page.locator(".lumir-hp-tool-summary").click();

  const rows = page.locator(".lumir-hp-tool-row");
  await expect(rows).toHaveCount(2);
  const ok = rows.nth(0);
  await expect(ok).toHaveClass(/is-done/);
  await expect(ok.locator(".lumir-hp-tool-name")).toHaveText("explicit_skill");
  await expect(ok.locator(".lumir-hp-tool-args")).toHaveText("acc-skill-abc");
  await expect(ok.locator(".lumir-hp-tool-out")).toHaveText("· 已加载");

  const failed = rows.nth(1);
  await expect(failed).toHaveClass(/is-fail/);
  await expect(failed.locator(".lumir-hp-tool-args")).toHaveText("ghost");
  await expect(failed.locator(".lumir-hp-tool-out")).toContainText("skill_not_found");
});
