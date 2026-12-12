# Tasks: fix-harness-bracket-link-dec12

证据目录（git 外，worktree 内）：`.local/missions/fix-harness-bracket-link-dec12/`——worktree 清理前须由编排方复制到主仓 `.local/missions/` 下（REVIEW.md「证据只在终端跑过」条）。

## 1. 合同

- [x] 1.1 根因复核：lezer 探针（`probe-tree.mts`，证据目录）实测 `[甲 https://… 乙]` / `[https://…]` / `[https://…][r]` 的节点是 `Link > LinkMark, URL, LinkMark(, LinkLabel)`，
  `[https://a](https://b)` 有两个 `URL` 子节点，`![https://…]` 是 `Image > LinkMark"![", URL, LinkMark`；面板 `Link` 分支 `getChild("URL")` 取第一个，
  且 `URL` 子节点一律被跳过（修复前读数：`[甲 U 乙]` → `<a href=U>甲  乙</a>`，`[U]` → 空文本锚，`[U](T)` → `<a href=U>` 空文本，`[甲]` / `[x]()` → `href=""` 的死锚）。
- [x] 1.2 复用判断：`inlineTargetOf` 是只依赖 `SyntaxNode` 与取原文回调的纯函数，面板解析器与编辑器对 `Link` / `Image` / `LinkMark` / `URL` 节点形状同源，
  `harness-panel.ts` 已依赖 `./preview/*`——直接复用，不另写判据（单一真源）。理由与对照证据见 proposal Why 与 4.3。
- [x] 1.3 合同：ADDED「harness 面板里的方括号文本不构成链接」（输入分布：内容 × 后缀 × 外层强调 × 块上下文；标准链接目标取 `(` 之后；图片同一判据）。
  living「对话面板」requirement 与本条相容，不 MODIFIED。

## 2. 实现

- [x] 2.1 `src/harness-panel.ts`：引入 `inlineTargetOf`（包一层 `inlineTargetIn`），`Link` 分支按它分流：标准链接取 `target.url` 作 href、显示文本只渲染 `[` 与 `]` 之间（`renderLinkLabel`）；
  否则 `renderBracketText`（`LinkMark` / `LinkLabel` / `LinkTitle` 按正文，URL 走 `appendLiteralUrl`，其余子节点照常渲染，路径上下文透传）。
- [x] 2.2 `Image` 分支：无 `(target)` 的 `![S]` 走 `renderBracketText`；标准图片仍按转义原文展示（隐私口径不变）。`URL` 分支：`Link` / `Autolink` / `Image` 的直接子节点由宿主分支处理，其余（含强调里的）走 `appendLiteralUrl`。
- [x] 2.3 锚内不嵌锚：`renderInlineChildren` / `renderInlineNode` 新增 `inAnchor` 参数，标准链接显示文本里的 URL、角括号自动链接、强调内 URL 只落文本；`Autolink` 分支抽出。
- [x] 2.4 回扫既有场景（openspec-workflow「回扫既有场景」条）：`scripts/acceptance/scenarios/152-harness-transcript-link-and-time.md`、`tests/visual/scenes/{m460-harness-transcript-link-and-time,m634-harness-block-fullscreen,
  activatable-link-menu-dec11,fix-activatable-deviations-dec12,activatable-census}.spec.ts` 与 `tests/visual/fixtures/activatable-census/harness-*.md`、`tests/unit/harness-transcript-render.test.ts` 的面板输入只有裸 URL、`[文字](url)`、路径、
  `<url>`，没有方括号文本 / `![…]` 写法，期望无需改。（视觉基线像素：未改 `src/style.css`、`src/preview/**`、视觉 scene，且上述输入的 DOM 逐节点不变，不触发本地 visual 档，见 4.4。）

## 3. 测试与反向必红

- [x] 3.1 属性测试 `tests/unit/harness-bracket-link.test.ts`（12 条）：方括号文本 内容 10 × 后缀 6 × 强调 4 × 块 5 = 1200 用例、`![S]` 同分布 1200 用例（模型法：控制文档占位符 + 按构造给出的期望，不引用被测渲染器）；
  标准链接 9 种写法 × 强调 4 × 块 5 = 180 用例 + 无嵌套锚 / 非空 href 的绝对判据；标准图片 5 种写法；引用点 + 定义行、wikilink 形态、空目标 `[x]()`、路径候选同口径；
  生成器自检（含 URL 的内容在 `[S]` / `![S]` 下 URL 确挂在 `Link` / `Image` 之下，缺陷输入域）；与编辑器同判据对照（`standardLinkParts` / `standardImageTarget` 判标准 ⇔ 面板按标准形态渲染，含 `( x )`、`(<x>)`、带 title、`()`、`( )`、不相接、未闭合、转义等 13 种后缀 × 嵌套外括号）。
- [x] 3.2 反向必红（读数；日志在证据目录 `final-*.log` / `reverse-red-unit-*.log`）：
  - 面板还原到修复前（`git show origin/master:src/harness-panel.ts`）→ `pass 2 / fail 10`：方括号文本 `共 1200 条违例 / 1200 个用例`、标准链接 `共 120 条 / 180`、`![S]` `共 1080 条 / 1200`，
    其余绝对判据 / 引用点 / wikilink / 空目标 / 路径 / 编辑器对照均红；仅「标准图片照旧」一条保持绿（该行为未变，对照成立）。
  - `inlineTargetIn` 换成旧判据（有 `URL` 子节点 + 至少两个 `LinkMark`）→ `pass 5 / fail 7`：方括号文本 `共 840 / 1200`（恰为含 URL 且非角括号的 7 类内容 × 全部组合）、标准链接 `共 80 / 180`、`![S]` `共 840 / 1200`、编辑器对照红。
  - `Image` 分支恒按转义原文 → 只有 `![S]` 那一条红（`共 1080 / 1200`，`pass 10 / fail 1`）。
  - 标准链接显示文本里的 URL 仍产锚 → 标准链接两条红（`共 80 / 180`，`pass 9 / fail 2`）。
  - 方括号文本丢掉 `LinkMark` / `LinkLabel`（方括号不可见）→ `pass 4 / fail 7`（方括号文本 `共 1200 / 1200`）。
  - 标准链接 href 取标签里的第一个 URL → `pass 9 / fail 2`（`共 80 / 180`）。
  - 全部恢复后 `pass 12 / fail 0`（`final-green-unit.log`；每次变异前后 `diff` 核对源文件与变异前逐字一致）。
  测试自身缺陷登记（不计产品 FAIL）：生成器首版 `_斜 URL_` 的 `_` 被 GFM 并进 URL，内容改为 `_斜 URL 尾_`；替身首版缺 `childElementCount`，表格 cell 用例判「占位符不恰出现一次」，补齐后重跑。

## 4. 验收场景与门禁

- [x] 4.1 真机验收场景 `scripts/acceptance/scenarios/152b-harness-bracket-link-dec12.md` + mock fixture `harness-mock-bracket-link.json`（合成内容，`example.invalid`）；
  `coverage.mjs --write` 重生成 `COVERAGE.md`，`run.mjs --check` 静态校验 `CHECK PASS 152b-harness-bracket-link-dec12`。真机读数见 4.5。
- [x] 4.2 `npx --yes @fission-ai/openspec@1.12.0 validate --all --strict`：`Totals: 34 passed, 0 failed (34 items)`；`validate fix-harness-bracket-link-dec12 --strict`：`Change 'fix-harness-bracket-link-dec12' is valid`。
- [x] 4.3 `scripts/gate.sh quick`（非沙箱，代码 tip `63f0a356`，日志 `gate-quick2.log`）：`GATE RESULT: 15/15 PASS（SKIP 0）`，退出码 0。
  首跑（`gate-quick.log`）为 `GATE RESULT: 14/14 PASS（SKIP 1）`，退出码 0：`tsc-visual` 因 `tests/visual` 依赖未装 SKIP（环境，非产品；`pnpm --dir tests/visual install --ignore-workspace --frozen-lockfile` 后复跑 `tsc-visual` 为 PASS）。
- [x] 4.4 视觉档：未触发。`src/style.css`、`src/preview/**`、`tests/visual/scenes/**` 零改动（AGENTS.md「视觉门禁分层」的触发面），既有 harness 视觉场景的面板输入逐一回扫（2.4）不含方括号文本，`Link` 标准形态 / 裸 URL / 路径的 DOM 与修复前逐节点相同。

- [x] 4.5 真机场景 152b（编排方 2026-12-12 夜间授权，起跑前 `/tmp/lumir-acceptance-rmachine.lock`、`/tmp/lumir-device.lock` 不存在、无在场 Lumir 实例；驱动 `LUMIR_CU_BIN=scripts/acceptance/drivers/dsh/bin.mjs`，dev flavour，隔离配置与合成 vault）：
  - 首跑（代码 tip `63f0a356`）`FAIL 32.0s`：settle 步 2 条断言 FAIL、其余 PASS（原记「13 条 11 PASS」口径不清，见评审 r1 P3-1 更正）——`[甲 ` / ` 乙]` 两条是**测试 oracle 缺陷**（AX 静态文本值裁首尾空白，实测 `= "方括号一 [甲"` / `= "乙] 收尾。"`，断言误带空格），产品渲染读数正确（AXLink 文本为 URL 原文、方括号在场、标准链接 `AXLink URL` 与 `help` 都是 `(` 之后的目标）。不计产品 FAIL；只改断言形态、未放宽判据。
  - 修 oracle 后复跑（本分支代码）`PASS 12.5s`、15 条 PASS（前置 2 条 + settle 步 12 条断言 + 截图 1 张）：`.local/acceptance/2026-12-12/152b-harness-bracket-link-dec12/status.txt` = PASS。
  - 反向必红：同一场景在修复前的面板（`src/harness-panel.ts` 还原为 `origin/master` 版本，其余同分支）`FAIL`，settle 步 12 条断言里 9 条判红（方括号 `[甲` / `乙]` 可见、方括号里 / 引用点 / `![…]` / 表格 cell 里的 URL 文字、标签是 URL 的链接的标签文字与 `help` 目标）；3 条在修复前同样绿（`[r]` 后缀可见、`![` 可见、`not help=标签 URL`：修复前标签文本为空的锚不进 AX 树，该反向断言在修复前恒绿，属弱断言；`[r]` 与 `![` 两条是在场锚点，同样修复前恒绿；三条都不承担区分度，区分度由前面的正向断言承担）。证据：`.local/acceptance/2026-12-12-prefix-63f0a356-panel-master/152b-harness-bracket-link-dec12/`（status.txt = FAIL）。修复前的 AX 里 `[甲 U 乙]` 只有一个吞掉方括号的锚，与修复后 `AXStaticText "方括号一 [甲"` + `AXLink(URL)` + `AXStaticText "乙] 收尾。"` 三段对比成立。
  - 真机后 `src/harness-panel.ts` 已还原并 `diff` 核对与实现 tip 逐字一致；套件结束后无 stray Lumir 实例（`STRAY-SCAN none`），跑批锁已释放。

## 5. 收尾

- [x] 5.1 节点 2 记录按 `proposal.md` 的「节点 2：归档记录」五态表填写（归档前部分；独立评审、真机 152b、归档后部分由编排方补）。
