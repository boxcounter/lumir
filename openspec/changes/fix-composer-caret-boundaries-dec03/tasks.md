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
      删除与 `first last` 声明矛盾的旧注释并改准（编辑器面不动）。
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
