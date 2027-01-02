import { expect, test } from "@playwright/test";
import { DEMO_VAULT, fireFsEvent, remapCalls, requestAddVault, stubTauri } from "./tauri-stub";
// Guards: openspec:file-tree/未打开 vault 空态
// Guards: openspec:file-tree/全类型文件树展示
// Guards: openspec:file-tree/watch 驱动的增量刷新
// Guards: openspec:vault-workspace/新增 vault
// Guards: openspec:vault-workspace/vault 切换与整窗上下文替换
// Guards: openspec:vault-workspace/vault 注册表与显式重映射

test("非首启的未打开 vault 空态主界面", async ({ page }) => {
  // 首启模式已由 first-run-empty-state.spec.ts 覆盖；本页保留旧空态基线，因此显式给一个
  // 失效的非 null last_vault（firstRun=false，no_vault 撤下到既有空态）。
  await stubTauri(page, null, { lastVault: "/mock/missing-vault" });
  await page.goto("/");
  const openBtn = page.getByRole("button", { name: "打开 vault" });
  await expect(openBtn).toBeVisible();
  // M851：首屏不再预置 SAMPLE 演示文档——初始会话是空白未命名文档，左栏 D5/D6 是唯一
  // 指引（正观测：空态说明行在场，说明页面已就绪、这次读取是活的）。
  await expect(page.locator(".ft-empty")).toContainText("打开一个目录作为 vault");
  await expect(page.locator(".cm-content")).toBeVisible();
  expect((await page.locator(".cm-content").textContent())?.trim() ?? "").toBe("");
  await expect(page.locator(".tabstrip")).toBeHidden();
  await expect(page.locator("#startup")).toHaveCount(0);
  await expect(page.locator(".app-shell")).toHaveCSS("grid-template-columns", "236px 964px");
  await expect(page.locator(".titlebar")).toHaveCSS("height", "42px");
  await expect(openBtn).toBeInViewport();
});

test("打开 vault 后的全类型文件树", async ({ page }) => {
  await stubTauri(page, DEMO_VAULT);
  await page.goto("/");

  // 全类型混合展示：md / 目录 / PDF / 无扩展名文本都在（spec: 不只展示 Markdown）
  await expect(page.locator(".ft-vault-name")).toHaveText("demo-vault");
  for (const name of ["README.md", "docs", "src", "assets", "archive.pdf", "LICENSE"]) {
    await expect(page.locator(`.ft-row[title="${name}"]`)).toBeVisible();
  }

  // 目录展开/折叠
  await page.locator('.ft-row[title="docs"]').click();
  await expect(page.locator('.ft-row[title="docs/guide.md"]')).toBeVisible();
  await page.locator('.ft-row[title="src"]').click();
  await expect(page.locator('.ft-row[title="src/main.ts"]')).toBeVisible();

  // 点击 md 文件在编辑器打开（走 fs_read_file 桩）
  await page.locator('.ft-row[title="README.md"]').click();
  await expect(page.locator(".cm-content")).toContainText("Demo Vault");

  // 点击不支持的二进制给提示而非报错弹窗（spec scenario）
  await page.locator('.ft-row[title="archive.pdf"]').click();
  await expect(page.locator(".editor-notice")).toContainText("暂不支持预览");

  // 回到 md，提示层收起
  await page.locator('.ft-row[title="README.md"]').click();
  await expect(page.locator(".editor-notice")).toBeHidden();

  await expect(page.locator(".cm-content")).toContainText("Demo Vault");
  await expect(page.locator(".ft-row.is-current")).toHaveAttribute("title", "README.md");
  await expect(page.locator(".ft-row.is-current")).toHaveCSS("font-weight", "550");
  await expect(page.locator(".ft-row.is-current")).toHaveCSS("height", "25px");
});

test("watch 增量刷新保持展开状态", async ({ page }) => {
  await stubTauri(page, DEMO_VAULT);
  await page.goto("/");
  await page.locator('.ft-row[title="src"]').click();
  await expect(page.locator('.ft-row[title="src/main.ts"]')).toBeVisible();

  // 外部变更：根目录新建文件 + 删除 archive.pdf（spec scenario: 突发变更合并后的批次）
  await fireFsEvent(page, [
    { kind: "created", path: "scratch.md", entry_kind: "file" },
    { kind: "deleted", path: "archive.pdf", entry_kind: null },
  ]);

  // 新文件出现在对应位置，既有目录展开状态不丢（src/main.ts 仍可见）
  await expect(page.locator('.ft-row[title="scratch.md"]')).toBeVisible();
  await expect(page.locator('.ft-row[title="src/main.ts"]')).toBeVisible();
  await expect(page.locator('.ft-row[title="archive.pdf"]')).toHaveCount(0);
});

// 树头部常驻入口（形态 A，M163）：`button.ft-vault`（名称 + caret）打开列表浮层；
// 浮层底部的「新增 vault…」走与空态按钮相同的 vault_open 流程，树整体替换为目标 vault。
const ALT_VAULT_ROOT = "/Users/alex/notes-vault";

test("经浮层新增入口切换到另一个 vault", async ({ page }) => {
  await stubTauri(page, {
    ...DEMO_VAULT,
    switchTo: {
      root: ALT_VAULT_ROOT,
      entries: [
        { path: "inbox.md", kind: "file", size: 64, mtime_ms: 1757000000000 },
        { path: "projects", kind: "dir", size: 0, mtime_ms: 1757000000000 },
        { path: "projects/plan.md", kind: "file", size: 256, mtime_ms: 1757000000000 },
      ],
      files: {
        "inbox.md": "# Inbox\n\n第二个 vault 的收件箱。\n",
      },
    },
  });
  await page.goto("/");
  await expect(page.locator(".ft-vault-name")).toHaveText("demo-vault");

  await requestAddVault(page);

  // 头部与树整体替换为新 vault；旧 vault 条目不残留
  await expect(page.locator(".ft-vault-name")).toHaveText("notes-vault");
  await expect(page.locator('.ft-row[title="inbox.md"]')).toBeVisible();
  await expect(page.locator('.ft-row[title="projects"]')).toBeVisible();
  await expect(page.locator('.ft-row[title="README.md"]')).toHaveCount(0);

  // 新 vault 的文件可正常打开（附件索引 / fs_read_file 已指向新 vault）
  await page.locator('.ft-row[title="inbox.md"]').click();
  await expect(page.locator(".cm-content")).toContainText("Inbox");
});

// 重映射候选（M102 桌面验收缺陷）：目标路径未注册且存在失效注册时，
// open_vault 按契约返回空 entries + candidates——旧实现直接装载空树
//（vault 名已换、无任何条目，用户无出口）。修复后必须保持旧 vault，
// 并给出「作为新 vault 打开 / 确认映射」两个显式出口。
const COPY_VAULT_ROOT = "/Users/alex/Fieldnotes-copy";
const COPY_VAULT = {
  root: COPY_VAULT_ROOT,
  entries: [{ path: "note.md", kind: "file", size: 8, mtime_ms: 1757000000000 }],
  files: { "note.md": "# Note\n\n拷贝 vault 的内容。\n" },
  remapCandidates: [{ id: "vault-old", path: "/Users/alex/Fieldnotes" }],
};

test("切换命中重映射候选：不装载空树，作为新 vault 打开后正常显示", async ({ page }) => {
  await stubTauri(page, { ...DEMO_VAULT, switchTo: COPY_VAULT });
  await page.goto("/");
  await expect(page.locator(".ft-vault-name")).toHaveText("demo-vault");

  await requestAddVault(page);

  // 不得装载空树：保持旧 vault，sticky 提示给出出口。
  const chooser = page.locator(".lumir-toast", { hasText: "尚未注册为 vault" });
  await expect(chooser).toBeVisible();
  await expect(chooser).toContainText("/Users/alex/Fieldnotes");
  await expect(page.locator(".ft-vault-name")).toHaveText("demo-vault");

  await chooser.getByRole("button", { name: "作为新 vault 打开" }).click();
  await expect(page.locator(".ft-vault-name")).toHaveText("Fieldnotes-copy");
  await expect(page.locator('.ft-row[title="note.md"]')).toBeVisible();
  // 未走映射路径。
  expect(await remapCalls(page)).toEqual([]);
});

test("切换命中重映射候选：确认映射后按映射结果装载", async ({ page }) => {
  await stubTauri(page, { ...DEMO_VAULT, switchTo: COPY_VAULT });
  await page.goto("/");
  await expect(page.locator(".ft-vault-name")).toHaveText("demo-vault");

  await requestAddVault(page);
  const chooser = page.locator(".lumir-toast", { hasText: "尚未注册为 vault" });
  await chooser.getByRole("button", { name: "确认映射到此路径" }).click();

  // 映射意图传给后端（id + 新路径），随后按映射结果全量装载。
  await expect.poll(() => remapCalls(page)).toEqual([{ id: "vault-old", path: COPY_VAULT_ROOT }]);
  await expect(page.locator(".ft-vault-name")).toHaveText("Fieldnotes-copy");
  await expect(page.locator('.ft-row[title="note.md"]')).toBeVisible();
});
