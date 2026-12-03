# Tasks: fix-composer-caret-boundaries-dec03

## 1. 合同与规格

- [x] 1.1 `docs/specs/harness-composer.md`：HC7 扩展为「行中 / 行尾卡片锚点」，纳入 ⌃E / ⇧⌃E；
      新增 HC8「composer 行首标点不悬挂」与对应证伪方式。
- [x] 1.2 `openspec/changes/fix-composer-caret-boundaries-dec03/specs/harness/spec.md`：MODIFIED
      「CM composer 的 Emacs 文本导航族」整条替换（追加行尾条款与场景）+ ADDED「composer 行首
      标点不悬挂」。
- [x] 1.3 `validate --all --strict` 通过（40 passed / 0 failed）；`node scripts/openspec-archive-check.mjs`
      门禁模式 PASS（10 份 delta / 8 条 MODIFIED / 125 段，无丢段）。

## 2. 实现

- [x] 2.1 `src/style.css`：`.lumir-hp-composer .cm-content` 覆盖 `hanging-punctuation: none`；
      删除与代码不符的旧注释并改准（全局声明保留、编辑器 base theme 的 none 不变）。
- [x] 2.2 `src/harness-composer.ts`：`cardAnchorAfterLineStart` 允许 `pos === line.to`；
      `normalizedCardCaret` 对行尾折叠落点归一到 `assoc = -1`。
- [x] 2.3 `src/harness-composer.ts`：新增 `moveComposerLineEnd(view, extend)`，⌃E / ⇧⌃E 收口；
      保持 stock `cursorLineEnd` / `selectLineEnd` 落点与 extendSel 形态，一次 selection 事务。
- [x] 2.4 自检：不改 `src/keys.ts`、卡片 anchor / `mapPos` / decoration、`composerBlocks()` 块序；
      ⌃A 仍走 stock `cursorLineStart`，不新增归一。

## 3. 测试（先红后绿）

- [x] 3.1 `tests/unit/composer-nav.test.ts`：行尾归一矩阵（⌃E、⇧⌃E、后接文本行、无卡、别的行、
      下一行行首 ⌃B 回退）；假 view 的 `moveToLineBoundary` 与 stock assoc 对齐。
- [x] 3.2 `tests/visual/scenes/composer-midline-caret-dec02.spec.ts`：行首双引号几何（Ctrl+A）、
      ⌃E 原生 caret 在卡片下方（文末 / 后接文本行）、⇧⌃E 扩选、⌃E 后键入落点、行首 / 无卡对照。
- [x] 3.3 反向必红：回退两处源码修复（保留新断言），`webkit-realua` 引号几何判红（3 failed）、
      两引擎 ⌃E 判红（chromium 2 failed / webkit 2 failed）、单测 3 failed；恢复后同命令判绿。
      红 / 绿日志落 `.local/probes/composer-caret-boundaries-dec03/`。
- [x] 3.4 目标场景双引擎跑：`chromium` 16 passed、`webkit-realua` 16 passed；注释与报告注明
      chromium 无法识别 A（引号几何在 chromium 修前修后都绿）。

## 4. 验证

- [x] 4.1 `pnpm test`（全量单测）通过：2318 tests / 2318 pass / 0 fail。
- [x] 4.2 根 `tsc --noEmit` 通过（exit 0）。
- [x] 4.3 `tests/visual` 的 `tsc --noEmit` 通过（exit 0）。
- [x] 4.4 相关视觉场景（composer / harness 族 11 个文件）chromium 81 passed / 0 failed；不跑全量
      visual（留给主会话）。
- [x] 4.5 证据落主仓 `.local/probes/composer-caret-boundaries-dec03/`（git 外），红 / 绿日志与
      `README.md` 索引可 `ls`。

## 5. 验收场景评估

- [x] 5.1 结论：`scripts/acceptance` 的 AX 通道不暴露 contenteditable 光标位；本 change 不新增 /
      不修改验收场景，原生 caret 由 Playwright WebKit + 原生 DOM Selection 覆盖，native PASS 记
      「不适用 + 原因」。

## 6. 归档与证据

- [x] 6.1 `docs/backlog.md` 归档跟踪队列落一条本 change 记录（80/80 行，backlog-check PASS）。
- [x] 6.2 proposal 的节点 2 表按实际读数填写（implemented / released / machine PASS / native PASS /
      archived），不把部分覆盖写成全量 PASS。
- [x] 6.3 `git add` + `git commit`（不 merge、不 push、不归档）。

## 3b. r1 返修（K3 P2-1 / P2-2 / P3）

- [x] 3b.1 P2-1：`moveComposerLineEnd` 的扩选事务比较改为「端点变化照发；端点相同仅卡片
      assoc-only 修正放行」；无卡端点相同保持 stock no-op。
- [x] 3b.2 P2-2：扩选归一只作用于最终仍折叠的落点；非空反向选区交给 stock
      `EditorSelection.range` 推导 assoc，不再先归一临时空 cursor。
- [x] 3b.3 单测补 3 条：初始 caret 已在行尾锚点、反向非空选区 stock assoc、无卡 stock no-op。
- [x] 3b.4 场景补 2 条双引擎回归：初始 caret 已在行尾锚点（⇧⌃E 仍归到卡片下方）、反向非空选区
      （anchor 6 / head 1 → anchor 6 / head 4 / assoc +1）。
- [x] 3b.5 P3-2：新老行尾用例改为原生 caret 断言先跑；补跑红态，确认原生断言本身判红
      （lineIndex 0 vs 1、offset 4 vs 0、lineText AABB vs 空行）。
- [x] 3b.6 P3-1：style.css / design / proposal / spec 改准「全局声明保留、编辑器 base theme
      none 不变」。
- [x] 3b.7 返修后复跑：相关单测 54/54；双引擎目标场景各 18/18；全量前端单测 2321/2321；
      tsc 根与 tests/visual exit 0；相关视觉 81/81；docs-check / validate / archive-check PASS；
      红绿日志与 `README.md` 索引已更新到证据目录。
