# Tasks: fix-composer-midline-card-caret-dec02

## 1. 合同与规格

- [x] 1.1 `docs/specs/harness-composer.md` 新增 HC7「行中卡片锚点的 caret 归属」：折叠 caret 归卡片
      下方行、`assoc = -1`；行首锚点 / 无卡文本不归一；非空选区端点语义不变；判据是原生 DOM
      Selection，`coordsAtPos` 不得作 oracle。
- [x] 1.2 `openspec/changes/fix-composer-midline-card-caret-dec02/specs/harness/spec.md`：MODIFIED
      「CM composer 的 Emacs 文本导航族」，整块复制 living requirement 后追加条款与场景（不新造
      capability、不复制重复 requirement）。
- [x] 1.3 `npx --yes @fission-ai/openspec@1.12.0 validate fix-composer-midline-card-caret-dec02 --strict`
      通过；`node scripts/openspec-archive-check.mjs` 门禁模式判 delta 无丢段。

## 2. 实现（只动共享 composer 水平移动层）

- [x] 2.1 `src/harness-composer.ts`：`runComposerCommand` 的 `editor.cursor-forward` /
      `editor.cursor-backward` / `editor.extend-char-forward` / `editor.extend-char-backward` 收口到
      `moveComposerChar(view, forward, extend)`。
- [x] 2.2 折叠落点归一：空 range、`assoc >= 0`、head 落在行中卡片锚点（`anchor > line.from &&
      anchor < line.to` 且 `composerAttachmentsField` 有同 anchor 卡片）时重建为 `cursor(head, -1,
      bidiLevel, goalColumn)`；行首锚点 / 无卡文本 / 非空选区不动。
- [x] 2.3 移动目标仍用 `view.moveByChar`（折叠）与 stock `extendSel` 形态（扩选）；每次按键只发
      一次 `{selection, scrollIntoView:true, userEvent:"select"}`，不追加文档事务。
- [x] 2.4 自检：不改 `src/keys.ts`、不改卡片 decoration / anchor / `mapPos`、不写 msgquote 专属
      分支、不引入 `coordsAtPos` / DOM 几何反推。

## 3. 测试（先红后绿）

- [x] 3.1 `tests/unit/composer-nav.test.ts` 新增 assoc 归一矩阵：行中后退 / 前进 / 选区折叠 /
      行首锚点 / 无卡文本 / 多卡同锚 / 双向扩选；既有 24 条命令映射与列位用例保持绿。
- [x] 3.2 新增 `tests/visual/scenes/composer-midline-caret-dec02.spec.ts`：以
      `document.getSelection()` 的节点 / offset / rect 为判据，断言原生 caret 在卡片后目标
      `.cm-line`；覆盖 ⌃B、←、⌃F、⇧⌃B→⌃B 折叠、⇧⌃F / ⇧⌃B 扩选、行首锚点、无卡文本、多卡同锚、
      后退后键入的输入落点。
- [x] 3.3 `tests/visual/playwright.config.ts` 的 `webkit-realua` testMatch 加入该场景文件；同一场景
      在 `chromium` 与 `webkit-realua` 两个 project 各跑一遍并通过。
- [x] 3.4 反向必红：临时移除归一逻辑（保留新断言）复跑单测与目标场景，确认 assoc / DOM Selection
      断言判红（后退 / 折叠 / 多卡同锚），日志落 `.local/probes/composer-caret-dec02/red/`；恢复归一转绿，
      日志落 `green/`。红绿两次读数齐全后本项才算完成。「输入落点」用例只作输入行为守卫，红态同样
      为绿（模型 head 决定落点），MUST NOT 计入反向必红或用作 assoc 判据。

## 4. 验证

- [x] 4.1 `pnpm test`（全量单测）通过。
- [x] 4.2 `pnpm exec tsc --noEmit`（根 tsconfig）通过。
- [x] 4.3 `tests/visual` 的 `tsc --noEmit` 通过。
- [x] 4.4 目标场景双引擎跑：`chromium` + `webkit-realua`；不跑全量 visual（主会话统一跑）。
- [x] 4.5 证据落主仓 `.local/probes/composer-caret-dec02/`（git 外），不在 worktree 内；报告给出
      可 `ls` 的绝对路径。

## 5. 验收场景评估（新增 / 更新验收场景项）

- [x] 5.1 评估结论已记录：`scripts/acceptance` 场景 140 的头部与 README 明确 AX 不暴露
      contenteditable 光标位，现有判据只能观察「导航后键入字符的落点」；`layoutProbe` 是 layout
      通道，不是 caret 通道。本 change **不新增 / 不修改**验收场景，不造假读数；桌面原生 caret
      由 Playwright WebKit + 原生 DOM Selection 覆盖，是否补桌面截图取证由主会话裁决。

## 6. 归档与证据

- [x] 6.1 `docs/backlog.md` 归档跟踪队列落一条本 change 记录（完成 change 的机器判据）。
- [x] 6.2 proposal 的节点 2 表按实际读数填写（implemented / released / machine PASS / native PASS /
      archived），不把部分覆盖写成全量 PASS。
- [x] 6.3 `git add` + `git commit`（不 merge、不归档、不 push）。
