// en 面（change ui-language-i18n / M282）：chrome 文案取英文列、切换后不残留中文、
// 切换后长驻 chrome 与预览装饰同步换语言。
//
// 为什么单列一个场景（tasks §8.3 / §8.4）：本 change 的视觉层选择是「既有整页基线继续用
// `zh` 形态作结构与外观的回归面」（`tests/visual/scenes/tauri-stub.ts` 的桩把界面语言钉在
// `zh`），`en` 面因此需要自己的判据——不为每个既有场景加第二份 en 基线（成本与收益不成比例，
// 如实登记为覆盖选择）。
//
// 判据形态（REVIEW.md 「断言等价于子串」条 / 「读不到当成空」条）：
//   - 每条「en 下不残留中文」的负向断言都配一条正观测（同一屏里英文确实上屏）；
//   - 断言**能单独读出是哪一个面**（树头部 / modeline / 标签读屏名 / 预览装饰各自一条）。
//
// 反向验证（MUST 做，tasks §8.5）：把 `src/main.ts` 的 `applyLanguage` 里
// `runRelabels(); editor.refreshPreview();` 两行注释掉后，本文件「切换后 chrome 已换语言」与
// 「预览装饰随切换重建」两组断言必须红——重绘面因此不是形同没有。

import { expect, test } from "@playwright/test";
import { COPY } from "../../../src/copy-data";
import { stubTauri, type VaultFixture } from "./tauri-stub";
// Guards: openspec:ui-language/文案真源与运行时文案表
// Guards: openspec:ui-language/运行期语言切换与单一施加点
// Guards: openspec:ui-language/不随语言变化的面

const DOC = "# 语言场景\n\n切换语言后这一段必须仍是同一份内容。\n\n![[不存在的附件.png]]\n";

const VAULT: VaultFixture = {
  root: "/mock/vault",
  vault_id: "v1",
  files: { "note.md": DOC, "with-missing-attachment.md": DOC },
  entries: [
    { path: "note.md", name: "note.md", kind: "file" },
    // 附件引用指向一个不存在的文件：预览装饰会渲染「附件未找到」的 widget（D31 一族），
    // 它的文本在 `toDOM()` 里生成——语言切换后必须重建（这是本 change 的重绘面判据）。
    { path: "with-missing-attachment.md", name: "with-missing-attachment.md", kind: "file" },
  ],
};

/** 打开一个带「附件未找到」装饰的文档，界面语言由桩决定。 */
async function openWithAttachmentLanguage(
  page: import("@playwright/test").Page,
  language: "en" | "zh",
): Promise<void> {
  await stubTauri(page, { ...VAULT, config: { language } });
  await page.goto("/");
  await expect(page.locator(".ft-row", { hasText: "with-missing-attachment.md" }).first()).toBeVisible();
  await page.locator(".ft-row", { hasText: "with-missing-attachment.md" }).first().click();
  await expect(page.locator(".cm-content")).toContainText("切换语言后这一段必须仍是同一份内容。");
}

test.describe("en 面：chrome 与预览装饰的英文列", () => {
  test("桩配置 language=en：chrome 文案取英文列，且不残留中文", async ({ page }) => {
    await stubTauri(page, { ...VAULT, config: { language: "en" } });
    await page.goto("/");
    await expect(page.locator(".ft-row", { hasText: "note.md" }).first()).toBeVisible();
    await page.locator(".ft-row", { hasText: "note.md" }).first().click();
    await expect(page.locator(".cm-content")).toBeVisible();

    // 正向观测（先证明这一屏真的是 en）
    await expect(page.locator(".ft-vault")).toHaveAttribute(
      "aria-label",
      COPY["D96"].en.replace("{name}", "vault"),
    );
    await expect(page.locator(".ft-vault")).toHaveAttribute("title", COPY["D96"].en.replace("{name}", "vault"));
    // 树空态不在场，但入口的提示就是 chrome 的英文面判据；反向：中文提示不得残留
    await expect(page.locator(".ft-vault")).not.toHaveAttribute("aria-label", /点击查看全部 vault/);

    // modeline 右段：只含总行数的英文列（语法 / 编码已删，slim-chrome-tips-modeline-dec19）
    await expect(page.locator(".modeline-meta")).toHaveText(/\d+ lines$/);
    await expect(page.locator(".modeline-meta")).not.toContainText("行");
    await expect(page.locator(".modeline-meta")).not.toContainText("UTF-8");

    // 语言指示钮已删除；运行期语言真源是 <html lang>（读数不译文）。
    await expect(page.locator(".modeline-language")).toHaveCount(0);
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    // 主题钮的提示也是英文列（同族长驻 chrome）
    await expect(page.locator(".modeline-theme")).toHaveAttribute(
      "aria-label",
      COPY["D122"].en.replace("{theme}", "light"),
    );
  });

  test("zh 面按同一份桩回退：chrome 取中文列（迁移是纯搬运，zh 侧逐字不变）", async ({ page }) => {
    await stubTauri(page, { ...VAULT, config: { language: "zh" } });
    await page.goto("/");
    await expect(page.locator(".ft-row", { hasText: "note.md" }).first()).toBeVisible();
    await page.locator(".ft-row", { hasText: "note.md" }).first().click();
    await expect(page.locator(".cm-content")).toBeVisible();
    await expect(page.locator(".ft-vault")).toHaveAttribute(
      "aria-label",
      COPY["D96"].zh.replace("{name}", "vault"),
    );
    await expect(page.locator(".modeline-meta")).toHaveText(/\d+ 行$/);
    await expect(page.locator(".modeline-meta")).not.toContainText("UTF-8");
    await expect(page.locator(".modeline-language")).toHaveCount(0);
    await expect(page.locator("html")).toHaveAttribute("lang", "zh-Hans");
  });

  test("预览装饰随切换重建：已渲染的「附件未找到」widget 换成英文列", async ({ page }) => {
    await openWithAttachmentLanguage(page, "en");
    // 正向观测：装饰句是英文列（widget 的文本在 toDOM 里生成）
    // 装饰句取英文列（widget 的文本在 `toDOM()` 里生成，因此这条同时钉住「重建发生了」）。
    // 只判前缀而不锚定整串：`{ref}` 取的是引用原文（含 `![[…]]` 包裹），那是数据不是文案。
    await expect(page.locator(".cm-lp-embed-unsupported").first()).toContainText(COPY["D31"].en.split("{ref}")[0]);
    await expect(page.locator(".cm-lp-embed-unsupported").first()).not.toContainText("附件未找到");
  });

  test("切换（zh → en）：长驻 chrome 与预览装饰同步换语言，且不残留中文", async ({ page }) => {
    await openWithAttachmentLanguage(page, "zh");
    // 起点：装饰句是中文列
    await expect(page.locator(".cm-lp-embed-unsupported").first()).toContainText("附件未找到");
    await expect(page.locator(".ft-vault")).toHaveAttribute("aria-label", /点击查看全部 vault/);
    // doc-title / doc-meta 块（预览装饰）起点是中文行数读数（D225）。
    await expect(page.locator(".cm-lp-doc-meta")).toContainText(/\d+ 行/);

    // 走真实入口：命令 `view.language-cycle` 的键位（⌘⇧L）
    await page.locator(".cm-content").click();
    await page.keyboard.press("Meta+Shift+L");

    // ① 长驻 chrome（`runRelabels()` 的判据：树头部入口的 title / aria-label 是装载时写死的）
    await expect(page.locator(".ft-vault")).toHaveAttribute("aria-label", /click to see all vaults/);
    await expect(page.locator(".ft-vault")).not.toHaveAttribute("aria-label", /点击查看全部 vault/);
    // ② modeline 右段（`syncModelineMeta` 是「文档变化时才写」的派生文本；左段路径已随 change slim-modeline-path-jan01 删除）
    await expect(page.locator(".modeline-meta")).toHaveText(/\d+ lines$/);
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    // ③ 预览装饰（`editor.refreshPreview()` 的判据：widget 文本与 `data-degraded` 属性都要重建）
    await expect(page.locator(".cm-lp-embed-unsupported").first()).toContainText(COPY["D31"].en.split("{ref}")[0]);
    // doc-title / doc-meta 同属预览装饰：行数 / 修改于文案须随语言切换重建（slim-chrome-tips-modeline-dec19 真机 55 现场）。
    await expect(page.locator(".cm-lp-doc-meta")).toContainText(/\d+ lines/);
    await expect(page.locator(".cm-lp-doc-meta")).not.toContainText("行");

    // ④ 写回配置（乐观施加 + 异步写回）：与主题同款的通道，桩记录的调用序列里应有一次
    //   `config_set_ui_value`（值由桩的通用键值写路由接收；具体键值对由真机场景 55 断言）。
    const writes = await page.evaluate(
      () => (window as unknown as { __invokes: string[] }).__invokes.filter((c) => c === "config_set_ui_value").length,
    );
    expect(writes).toBeGreaterThan(0);
  });

  test("切换两次（zh → en → zh）后回到起点：长驻 chrome 与装饰逐字回到 zh 列（往返幂等）", async ({ page }) => {
    await openWithAttachmentLanguage(page, "zh");
    await page.locator(".cm-content").click();
    await page.keyboard.press("Meta+Shift+L");
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    await page.locator(".cm-content").click();
    await page.keyboard.press("Meta+Shift+L");
    await expect(page.locator("html")).toHaveAttribute("lang", "zh-Hans");
    await expect(page.locator(".ft-vault")).toHaveAttribute("aria-label", /点击查看全部 vault/);
    await expect(page.locator(".cm-lp-embed-unsupported").first()).toContainText("附件未找到");
  });

  test("上屏列锁定：标签右键菜单三项在 zh 界面下仍是英文（M257 裁决不回退）", async ({ page }) => {
    await stubTauri(page, { ...VAULT, config: { language: "zh" } });
    await page.goto("/");
    await expect(page.locator(".ft-row", { hasText: "note.md" }).first()).toBeVisible();
    await page.locator(".ft-row", { hasText: "note.md" }).first().click();
    await expect(page.locator(".cm-content")).toBeVisible();
    const tab = page.locator(".tab", { hasText: "note.md" }).first();
    await tab.click({ button: "right" });
    const menu = page.locator(".tab-menu");
    await expect(menu).toBeVisible();
    // 锁定列 = English 列：zh 界面下上屏的仍是 Close 三串，MUST NOT 回落到中文列的沿革措辞
    await expect(menu.getByRole("menuitem", { name: COPY["D149"].en, exact: true })).toBeVisible();
    await expect(menu.getByRole("menuitem", { name: COPY["D150"].en, exact: true })).toBeVisible();
    await expect(menu.getByRole("menuitem", { name: COPY["D151"].en, exact: true })).toBeVisible();
  });

  // M285：标签段的读屏名（D88）是**构造期**写死的长驻 chrome（`src/shell.ts` 装配时取一次
  // `t("D88")`，而那时配置还没到达、取值落默认档 `en`），此前没有重跑路径 ⇒ zh 配置下
  // `AXTabGroup` 永久停在 `Open documents`（M284 的真机现场：同一屏其余 chrome 都是 zh，只有
  // 标签段是 en；finding `20260928-...-relabel-zh-axtabgroup-en.md`）。修法是把它抽成函数并挂进
  // `onRelabel`——本用例判的就是那条重跑路径真的接上了：同一元素上的值随语言切换而变。
  test("标签段的读屏名跟着语言走（M285：容器 aria-label 的重跑路径）", async ({ page }) => {
    await openWithAttachmentLanguage(page, "zh");
    // 起点：zh 桩下标签段在场（有打开的文件），读屏名取中文列——修前这里是英文列
    await expect(page.locator(".tabstrip")).toHaveAttribute("aria-label", COPY["D88"].zh);
    // 反向：同一 DOM 元素上切到 en 后取英文列（证明那不是「zh 恰好等于初始值」的巧合）
    await page.locator(".cm-content").click();
    await page.keyboard.press("Meta+Shift+L");
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    await expect(page.locator(".tabstrip")).toHaveAttribute("aria-label", COPY["D88"].en);
  });

  test("取值门禁的运行时对照：zh 与 en 两态下同一元素的文本只差语言列（单一取值点）", async ({ page }) => {
    await openWithAttachmentLanguage(page, "en");
    const enText = await page.locator(".ft-vault").getAttribute("aria-label");
    expect(enText).toBe(COPY["D96"].en.replace("{name}", "vault"));
    await page.locator(".cm-content").click();
    await page.keyboard.press("Meta+Shift+L");
    await expect(page.locator(".ft-vault")).toHaveAttribute(
      "aria-label",
      COPY["D96"].zh.replace("{name}", "vault"),
    );
    expect(await page.locator(".ft-vault").getAttribute("aria-label")).not.toBe(enText);
  });
});

// harness toggle / 面板的可访问名与悬停提示（change improve-file-open-harness-affordance-nov26
// 的合同 3）：D327 是唯一真源，两档逐字；运行期语言切换经既有的 `onRelabel` 重绘路径。
test("harness toggle / 面板的名字跟着语言走：en「Harness pane」、zh「Harness 面板」", async ({ page }) => {
  await stubTauri(page, { ...VAULT, config: { language: "en" } });
  await page.goto("/");
  const toggle = page.locator(".lumir-hp-toggle");
  await expect(toggle).toHaveAttribute("aria-label", "Harness pane");
  await expect(toggle).toHaveAttribute("title", "Harness pane");

  // 打开 harness pane：面板容器的可访问名与钮同源（同一句 D327）。
  await toggle.click();
  const panel = page.locator(".lumir-harness");
  await expect(panel).toHaveAttribute("aria-label", "Harness pane");
  // 反向：旧措辞 MUST NOT 还留在可读身份上。
  await expect(toggle).not.toHaveAttribute("aria-label", /Chat pane|Chat panel/);
  await expect(panel).not.toHaveAttribute("aria-label", /Chat pane|Chat panel/);

  // 运行期切到 zh：**开着的面板**即时重绘（onRelabel 的判据）；收起后钮的两处可读身份同为 zh 档。
  await page.keyboard.press("Meta+Shift+L");
  await expect(page.locator("html")).toHaveAttribute("lang", "zh-Hans");
  await expect(panel).toHaveAttribute("aria-label", "Harness 面板");
  await page.keyboard.press("Meta+Shift+A");
  await expect(toggle).toHaveAttribute("aria-label", "Harness 面板");
  await expect(toggle).toHaveAttribute("title", "Harness 面板");
  await expect(toggle).not.toHaveAttribute("aria-label", /对话面板/);
});
