# Proposal: composer caret 边界——行首标点不悬挂 + 行尾卡片锚点归属

- Change ID: `fix-composer-caret-boundaries-dec03`
- 日期: 2026-12-03
- 角色: Alex Lee（评审 / 裁决），AI agent（起草）

> 节点 1（提案评审）：Alex 2026-12-03 报告两处缺陷（composer 行首直双引号 Ctrl+A 后原生 caret
> 看起来停在引号之后；⌃E 落在行尾卡片锚点时原生 caret 停在卡片上方），并要求按已定位根因做小型
> 合同修复。本提案视为批准，实现范围以 What Changes / Non-goals 为界，不另行扩 scope。

## Why

两处缺陷共享同一个边界语义：**原生 caret 的 DOM 归属与模型插入点不一致**。

1. **行首标点悬挂（A）**：composer 首字符为直双引号时，⌃A 的模型 `head = 0` 与 DOM offset 0
   都正确，但 WebKit 的 `hanging-punctuation: first last`（全局 `.cm-content` 声明；编辑器面另有
   base theme `none`）把引号字形悬挂到内容盒外约 7px；offset 0 的原生 caret 仍画在内容盒起点，
   视觉上像停在引号之后。composer 是输入面，插入点必须与首字符对齐。
2. **行尾卡片锚点（B）**：卡片是零长度 block widget，行尾锚点（`pos === line.to`）与行中锚点
   同样把同一偏移拆成上下两行。⌃E 的模型 `head = line.to / assoc = +1` 正确，但 CM 的 DOM 选区
   同步按 `main.assoc || 1` 选 side，+1 解析到卡片**上方**行的行尾——原生 caret 在上、键入落在
   下。既有 HC7 归一逻辑把 `pos >= line.to` 排除在外，行尾锚点没有被覆盖。

## What Changes

1. **合同**：`docs/specs/harness-composer.md` 的 HC7 从「行中卡片锚点」扩展为「行中 / 行尾卡片
   锚点」，并把 ⌃E / ⇧⌃E 纳入归一命令；新增 HC8「composer 行首标点不悬挂」，规定首个字形左缘
   与内容盒左缘对齐、编辑器的悬挂排版不变。
2. **规格增量**：`harness` capability 的「CM composer 的 Emacs 文本导航族」按 MODIFIED 整条替换
   （整块复制 living requirement 后追加行尾条款与场景）；另 ADDED「composer 行首标点不悬挂」。
3. **实现（A）**：只在 `.lumir-hp-composer .cm-content` 覆盖 `hanging-punctuation: none`；全局
   `.cm-content` 的 `first last` 声明保留、编辑器既有 base theme 的 `none` 不变，并删除与代码
   矛盾的旧注释。
4. **实现（B）**：`cardAnchorAfterLineStart` 允许 `pos === line.to`；`normalizedCardCaret` 对行尾
   折叠落点归一到 `assoc = -1`；⌃E / ⇧⌃E 收口到 `moveComposerLineEnd`，保持 stock
   `cursorLineEnd` / `selectLineEnd` 的落点与 extendSel 形态，一次 selection 事务。
5. **测试（先红后绿）**：`composer-midline-caret-dec02.spec.ts` 增补行首引号几何、⌃E / ⇧⌃E 原生
   caret 归属、行首 / 无卡对照；`composer-nav.test.ts` 增补行尾归一的纯状态矩阵。新断言先构造
   必红输入实测，再恢复判绿。
6. **验收场景评估**：`scripts/acceptance` 的 AX 通道不暴露 contenteditable 光标位；本 change 不
   新增 / 不修改验收场景，原生 caret 由 Playwright WebKit + 原生 DOM Selection 覆盖。

## Non-goals

- 不改统一键位表（`src/keys.ts`）与命令 id；⌃A 保持 stock `cursorLineStart`，不新增归一。
- 不改卡片 anchor 契约、`mapPos(anchor, -1)` 映射、插入落位规则与 `composerBlocks()` 块序。
- 不改卡片 decoration 的 `block` / `side` 与 widget DOM 结构。
- 不改编辑器既有的 base theme `none`；全局 `.cm-content` 的 `first last` 声明保留不动。
- 不引入 `coordsAtPos`、`caretRangeFromPoint` 或折叠 Range 矩形作为 caret 绘制位置的 oracle。
- 实现 worker 不跑全量视觉门禁（由主会话在合并前执行）；不更新任何视觉基线，不打包 / 不发布。

## Impact

- 影响的 specs：`harness`（1 条 MODIFIED + 1 条 ADDED）。
- 影响的代码：`src/style.css`（composer 覆盖与注释）、`src/harness-composer.ts`（行尾归一与
  `moveComposerLineEnd`）。
- 影响的测试：`tests/unit/composer-nav.test.ts`、`tests/visual/scenes/composer-midline-caret-dec02.spec.ts`
  （该文件已在 `webkit-realua` 名单，无需改配置）。
- 影响的文档：`docs/specs/harness-composer.md`、本 change 的 proposal / design / tasks。
- 关联约束：`REVIEW.md`『断言等价于子串』条——断言用 DOM Selection 节点 / offset 与首字符矩形，
  不用文本子串；『同一语义两处真源』条——落点仍由 CM 原语给出，包装不复制 bidi / 字素逻辑。
- 真机面：AX 不暴露 composer caret，native PASS 记「不适用 + 原因」；桌面手感由主会话裁决。

## 节点 2：归档记录（实现完成后填写）

| 状态 | 值 | 证据指针 |
|---|---|---|
| implemented | 是 | 合并 `6e40ac3304cba3cdde20b3cae7d2e72e8c0ada04`；最终评审 tip `cf8561f578b2cd62dc6150ddd8c8af68813309c4`；实现只动 `src/style.css` 与 `src/harness-composer.ts` |
| released | 否：本批不打包 | — |
| machine PASS | 是（quick / 完整视觉；all 按同批已裁例外不另跑） | 完整视觉 `GATE RESULT: 15/15 PASS（SKIP 0）`，exit 0（`.local/missions/composer-caret-boundaries-dec03/gate-visual.log`）；r1 返修后 `pnpm test` 2321/2321、目标场景 chromium 18/18 与 webkit-realua 18/18、相关视觉 81/81；`validate --all --strict` 40/40、`openspec-archive-check` 与 `docs-check.sh` PASS（`.local/probes/composer-caret-boundaries-dec03/{red,green}/`）；同批本地 all 内存例外与最终 CI 口径见下 |
| native PASS | 不适用（无真机项） | `scripts/acceptance` 的 AX 通道不暴露 contenteditable 光标位；原生 caret 由 Playwright WebKit + 原生 DOM Selection 覆盖 |
| archived | 是 | 归档提交 `b9420596`；`--archived` PASS（1 条 MODIFIED / 16 段 / 人工恢复 0 / 声明认领 0） |

**反向必红（新断言）**：回退两处源码修复后，`webkit-realua` 3 failed（引号几何 + 2 条 ⌃E）、
chromium 2 failed（2 条 ⌃E）、单测 3 failed；恢复后全部转绿。`⇧⌃E` 与「⌃E 后键入」红态即绿
（stock `EditorSelection.range` 对非空前向选区已给 `assoc = -1`；键入落点由模型 head 决定），
只作守卫，不计入反向必红。详见 `design.md` §3 与证据目录。

未发生项按 workflow「状态分列」写原因，不留空；归档前五要件与归档后读数由 tower 归档时补齐。

归档前放行：机器 + 独立评审放行（五要件）。K3 clean/merge 绑 `cf8561f578b2cd62dc6150ddd8c8af68813309c4`，
P1/P2/P3=0（`.local/reviews/composer-caret-boundaries-dec03/k3-final.md`）；tasks 全勾；最终 tip quick
`GATE RESULT: 13/13 PASS（SKIP 0）`、exit 0（`.local/missions/composer-caret-boundaries-dec03/gate-quick-final-tip.log`）；
`openspec-archive-check` 门禁模式 PASS、`validate --all --strict` 40/40、归档队列唯一（均由该次 quick 覆盖）。

同批本地 all 例外：Alex 2026-12-03 采纳「以 quick、完整视觉、真机证据和合并后的远端 CI 为准，明确记录
本地 all 内存红项，不伪装成全绿」。同机 master 266.91MB 与 TAB 分支 270.31MB 均超过本地 250MB 红线，
且性能规格限定绝对阈值环境为 macos-15；本 change 不另跑预期同样受该存量红项阻塞的 all，最终性能由合并后的
标准 CI 环境判定。

归档包装器：harness `+ 1, ~ 1, - 0, → 0`；修链 0 处，links 728 条全可达；
`openspec-archive-check --archived` 于 2026-12-03 PASS。
