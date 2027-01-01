# Proposal: Harness 空态 tips 增加第三条「新建会话」（⌘⇧N）

- Change ID: add-harness-new-session-tip-jan01
- 日期: 2027-01-01
- 角色: Alex Lee（评审/裁决），AI agent（起草）
- 节点 1：通过。Alex 2027-01-01 16:10 原话：「我希望“新建会话”这个快捷键也出现在harness pane的tips里面……这个基线我就通过了，不用等我审批，不用卡在我这儿」。范围严格限于：Harness 空态 tips 从两条改为三条，第三条是「新建会话」（⌘⇧N，`harness.new-session`），放在末位；因此变化的视觉基线已由 Alex 预先批准，仍逐张核对「只多了一条 tips」。

## Why

change `add-harness-new-session-key-jan01` 给新建 harness 会话加了 ⌘⇧N，但 Harness 空态 tips 只列 ⌘⇧A（面板）与 ⌘⇧H（会话列表）两条，新键没有可发现的入口。Alex 要求把它也放进 tips。

## What Changes

- `harness`「Harness 空态 tips 与显式新建会话焦点」MODIFIED：tips 从两条改为三条，第 3 条「新建会话」（⌘⇧N，`harness.new-session`，说明「开始新的对话。」/ "Start a new chat."）；两个场景的「恰好两条」「只有两条」随之改为三条。
- `harness`「Harness composer、空态与运行提示排版」MODIFIED：正文与场景里「两条 tips」的引用改为三条，其余逐字不动（避免 living spec 新旧表述并存）。
- 文案：新增 D1640（标签「新建会话」/ "New session"）、D1641（说明）。键位字形仍从默认绑定表派生。
- 重新生成 lumir skill（AI 入口）。

## Non-goals

- 不改 content pane 的四条 tips，不改 tips 的样式与结构。
- 不改 ⌘⇧N 命令本身；不碰 `add-harness-new-session-key-jan01` 新增的「新建会话的键盘入口」requirement。

## Impact

- 影响的 specs：harness
- 影响的代码：`src/workspace-tips.ts`、`src/copy-data.ts` + `文案-Copy.md`、`src/harness-panel.ts`（注释）
- 测试：单测 `tests/unit/workspace-tips.test.ts`；视觉场景 `harness-composer-tips-dec17` / `harness-session-picker-key-dec15` / `slim-chrome-tips-modeline-dec19` / `harness-new-session-key-jan01` / `m303-harness-panel`；真机场景 1370、1307 加第 3 条判据，其余场景只改注释口径
- 视觉：Harness 空态多一条 tips；含 Harness 空态的整页基线随之变化（清单见 tasks 3.5）
- 依赖：承接 `add-harness-new-session-key-jan01`（`harness.new-session` 命令与默认绑定来自它）

## 节点 2：归档记录

口径见 `docs/process/openspec-workflow.md`「状态分列」「失败与 finding 归类」「证据可复核性」。

| 状态 | 值 | 证据指针 |
|---|---|---|
| implemented | 是 | 提交 `8402fbeb`（分支 `feat/harness-tips-new-session-jan01` 的单提交，快进进 master） |
| released | 否 | 本批不打包 |
| machine PASS | 是 | `8402fbeb` 上 `scripts/gate.sh visual`：`GATE RESULT: 19/19 PASS（SKIP 0，沿用 0）`，gate-exit 0，日志 `/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/jan01/tips-newsession/gate-visual.log`（日志头 `HEAD 8402fbeb…`） |
| native PASS | 是 | 打包测试版 `com.lumir.app.acceptance`（构建自 master `8d01e289`，`/Users/boxcounter/Code/Boxcounter/lumir/.local/acceptance/test-build/Lumir.app.fingerprint.json` 的 `commit` 字段；2027-01-01 21:37–22:25 跑批）；逐个读过 `status.txt`：1370、1307、1307@bg、897、18、18@bg、79、79@bg、263、885 为打包测试版 PASS；877 在打包版首跑 INVALID（环境项），改用 dev flavour（`pnpm tauri dev`，主仓）复跑 PASS；目录 `/Users/boxcounter/Code/Boxcounter/lumir/.local/acceptance/2027-01-01-jan01/<场景 id>/status.txt`，汇总 `summary.md` / `results.json` |
| archived | 是 | 见下「归档后」 |

**归档前（五要件）**

1. 方案已批准：Alex 2027-01-01 16:10 原话「我希望“新建会话”这个快捷键也出现在harness pane的tips里面……这个基线我就通过了，不用等我审批，不用卡在我这儿」（文首节点 1；`/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/jan01/brief.md`「追加裁决」）。基线变化已预先批准，仍逐张核对（见要件 4）。未扩范围。
2. 独立评审：r1（**评审 tip `8402fbeb`** = 进 master 的提交）verdict **nits**（无 P1 / P2）、合并建议 **merge**（`/Users/boxcounter/Code/Boxcounter/lumir/.local/reviews/jan01-tips-newsession/review-r1.md`）。两条 P3 按建议在本记录落实：P3-1 m303 只有变异 A 读数（见要件 4）；P3-2 三个证据绝对路径已写进本块与 tasks。
3. tasks：全部勾选。
4. 门禁与真机：见上表。基线逐张核对图 `/Users/boxcounter/Code/Boxcounter/lumir/.local/reviews/jan01-tips-newsession/baseline-check/`，结论在评审 r1「基线逐张核对」节（差异只在 tips 区；harness-history-gap 另有 modeline 左段去路径，属已批 modeline 瘦身）。反向必红：变异 A `/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/jan01/tips-newsession/tips-mutA.log`（6 + 1 条红）、变异 B `/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/jan01/tips-newsession/tips-mutB.log`（并行段 6 条红），恢复 `/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/jan01/tips-newsession/tips-struct-green.log`（66 + 5 passed）。**如实记录**：变异 B 的串行段（m303 所在）与补跑 `/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/jan01/tips-newsession/tips-mutB-m303.log` 因端口 4308 被占拒跑，属环境 INVALID，m303 只有变异 A 的有效读数，不写成两组都验过。远端 CI（2027-01-01 22:3x 用 `gh run list --branch master` 现读）：`d901329d` 的 rust / docs-check / visual / perf 四条均 `completed success`；`8402fbeb` 的 docs-check / visual / perf 均 `success`（未改 rust.yml 路径，rust 不适用）；`8d01e289` 四条均 `success`（如 [rust](https://github.com/boxcounter/lumir/actions/runs/53146497068)、[docs-check](https://github.com/boxcounter/lumir/actions/runs/53146497191)）。
5. 规格对账：归档前（分支 `chore/archive-jan01-batch`）`node scripts/openspec-archive-check.mjs` 门禁模式 PASS；`npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` PASS；`docs/backlog.md` 归档跟踪队列恰一条本 change 条目。读数见下「归档后」前的提交说明与批次报告。依赖：承接 `add-harness-new-session-key-jan01`（命令与默认绑定），该 change 已先归档（`04d837b0`，`--archived` PASS）；本 change 改的两条 harness requirement 无其他活跃 delta 触及。

**归档后**

- 包装器：`Totals: + 0, ~ 2, - 0, → 0`；`归档后修链 0 处（扫过 3 篇 Markdown / 0 条相对链接）`；`openspec-links: PASS（校验 845 条相对链接，全部可达）`；`openspec-archive: lumir skill 无变化`。
- 归档提交 `24d5c17a`；`--archived` 审计：`openspec-archive-check: PASS（openspec/changes/archive/2027-01-01-add-harness-new-session-tip-jan01：2 条 MODIFIED，对比 31 段；人工恢复 0 段，声明认领 0 段）`（2027-01-01）。

机器 + 独立评审放行（节点 2 五要件齐，未命中送裁例外）。
