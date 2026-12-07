# Proposal: 修验收套件里陈旧的断言（oracle 缺陷，不计产品 FAIL）

- Change ID: fix-stale-acceptance-oracles-dec06
- 日期: 2026-12-06
- 角色: Alex Lee（评审/裁决），AI agent（起草）

> **裁决留痕（2026-12-06，Alex）**：「断言立项」。范围 = 6 个场景的陈旧断言 + 726 的 4 条形状正则。
> 调查结论的出处：本 change 起草前的独立只读调查（逐条归因 + 证据指针）。

## Why

验收套件里有 6 个场景的断言依赖 2026-09 / 10 的观察或旧布局坐标，今天在**任何**驱动下都会红：

- `34-restyle-theme-skeleton`（2 条）、`39-titlebar-identity`（3 条）、`96-harness-transcript-restore`（1 条）：
  断言要求「两段文本合并成同一条 `AXStaticText`」。当前 DSH **不**合并，同日与 2026-11-28 的 KimiCU dump 也证明
  KimiCU 今天同样不合并；DOM 侧 `.modeline-left` / `.modeline-right` 与 `.titlebar-identity` 都是 `display: flex`、
  子 span 是块级盒，WebKit 逐个报 `AXStaticText`。
- `117-harness-composer-soft-break`（2 条）、`224-harness-scroll-lock`（1 条）、`64-bold-selection-drawselection`（4 条）：
  像素探针坐标随布局漂移。产品行为正确（两行都在、确实滚到底、选区带画出来了），探针分别落在「比实际行位低约 14 窗口点」
  「两行之间的空白带」「选区带上沿上方 1 像素」。
- `726-harness-skill-hybrid-invocation` 的 4 条形状正则**必然不可能匹配**：`raw_name` 序列化在 `name` 与 `status` 之间；
  `lumir_user_origin` 排在 `role` 之前——两个字段都是断言写完之后加入的。

这 6 个场景在 `.local/acceptance/` 里**没有任何历史证据目录**，说明它们从未在记录过的批次里跑绿过：属 latent red，
不是 DSH 驱动引入的回归。按仓库口径这是**测试 oracle 缺陷**，不计产品 FAIL。

后果：core 批的定位是「每批合并后、Alex 验收前由 agent 先跑一遍，Alex 只看 FAIL 项与手感项」。恒红让这条纪律退化成
「Alex 每次都要看 6 条已知红」，而恒红会掩盖真红。

## What Changes

逐条按调查给出的改法（每条改完做反向必红）：

1. **34**：`:42` / `:55` 拆成两条独立判据（`keys.md` 一条 + 已有的 `Markdown · \d+ 行 · UTF-8`）；要保「左右两段同属 modeline」
   就用「同一父节点下的相邻同级」结构判据（`lib/ax.mjs` 的 `nextSiblingNode` 已有先例），不要退回整棵树文本正则。
   `:102-106` 的「已知边界」按当前实测改写。
2. **39**：`:15` / `:44` 改成「标识块两个相邻同级 `AXStaticText`，文本恰为 `Lumir` 与版本号」的结构判据；`:29` 改成
   「modeline 右段尾有一个文本恰为 `· $appVersion` 的节点」；`:101-107` 的已知边界按当前实测改写。
3. **96**：`:218-221` 改用套件**已经为此写好**的 `metaLine` 判据（`lib/execute.mjs` 的 `metaLineReading` + `lib/ax.mjs` 的
   `nextSiblingNode`）：`metaLine: { role: "Agent", time: "/· ?(刚刚|[0-9]+ ?秒钟?前|[0-9]+ ?分钟前|[0-9]+ ?小时前|昨天)/" }`；
   `:272-277` 的注按当前实测改写。
4. **117**：按当前几何重标（两行态第一行 ≈(780,686)、第二行 ≈(780,709)；三行态第二行 ≈(780,686)、第三行 ≈(780,709)）；
   **更稳**的做法是让探针从 composer 的 AX bbox 派生而不是写死窗口点，或把 patch 放大到跨一整行。
   `steps.md:26` 那条「第二行没被挤下去」是假绿（采错了行），一并修。
5. **224**：重标到当前末行带（≈(760,609)），或改成对 transcript 容器底部一带做区域扫描（`lib/execute.mjs` 的 `geom.painted`
   已有该能力），避免单点落在行间空白。
6. **64**：把 `(480,156)` 下移到带内（y≈165–170，避开上沿 1 px 与行首抗锯齿）；给 `same` / `differ` 组补一条
   「带内 vs 带外」的防空转正观测（现在 `:74-76` 两条读数都白时会静默通过）。
7. **726 的 4 条形状正则**（`:113-116`、`:195-196`、`:218-219`）：改成键序无关的判据（对每个键单独判，或用 `file.jsonl` 的字段匹配）。
   **不动** `:330-331` 的请求行数那条——它由 `harness-agnostic-driver-dec06` 定性。

## Non-goals

- **不碰产品代码**（`src/**`、`src-tauri/**`）。
- **不碰 shim**（`scripts/acceptance/drivers/**`）——那是解耦 change 的范围。
- **不改判定层语义**（`lib/**`）。
- **不改** 726 的请求行数断言（由解耦 change 定性）。

## Impact

- 影响的 specs：无（零产品行为变更，`skip_specs: true`）。
- 影响的文件：`scripts/acceptance/scenarios/{34,39,96,117,224,64,726}-*.md`。
- 依赖：跑批验证需要 DSH 驱动——驱动已随 `harness-agnostic-driver-dec06` 合并进 master，本分支已 `git merge origin/master`（`2e1901f0`）并完成跑批验证（见节点 2 五态表）。
- 关联约束：验收场景的维护权（AGENTS.md「新功能 mission 必须附带新增/更新验收场景」）；oracle 缺陷按
  `docs/process/openspec-workflow.md` 的四类归因**不计产品 FAIL**。

## 节点 2：归档记录（实现完成后填写）

口径见 `docs/process/openspec-workflow.md`「状态分列」与「失败与 finding 归因」；
五要件与归档后强制完成步骤照 workflow 正文逐条填写。

| 状态 | 值 | 证据指针 |
|---|---|---|
| implemented | 是 | 分支 `test/stale-acceptance-oracles-dec06`，tip `2e1901f0`（未合并）：断言改写提交 `851e90c6` + `merge origin/master` `2e1901f0`；改动面 = 7 个场景文件 + 本 change 的 3 个 openspec 制品（评审核过无越界） |
| released | 不适用 | 本批不打包 |
| machine PASS | 是 | `scripts/gate.sh quick` → `GATE RESULT: 12/12 PASS（SKIP 1）`，退出码 0（tip `2e1901f0`；SKIP 为 `tsc-visual`——该 worktree 未装 `tests/visual` 依赖，本 change 不碰视觉代码）；`node scripts/acceptance/run.mjs --check` 退出码 0（335 场景，含 `COVERAGE.md` 生成一致性）；`bash scripts/acceptance/check-suite.sh` 408 tests / 0 fail；`openspec validate --all --strict`（钉 `@1.12.0`）全绿；`docs-check.sh` PASS。日志 `.local/missions/steer-dec06/gate-quick-stale-oracles.log` |
| native PASS | 是（本 change 范围内） | DSH 驱动 `--batch core` 37 场景 **35 PASS + 2 FAIL + 0 INVALID**（证据 `.local/acceptance/2026-12-07-stale-oracles/run2/core-batch/`）。本 change 的 7 个场景：**34 / 96 / 117 / 224 / 64 / 726 整场 PASS；39 的 3 条改写断言全 PASS**。两条 FAIL 均在范围外、未改断言：① 39 的「窗口拖拽 Δ≥8pt」实测 Δ=(0,0)（DSH 今日 4 次全失败、KimiCU 同日 PASS；归档补记 `de8bb94c` 曾归因为「疑似 DSH 驱动拖拽通道保真缺陷」，**该归因已被 `bb44b9ec` 与 2026-12-07 的探针证伪**（不连任何 DSH 驱动同样复现；根因未定，登记为 finding））；② 159 的瞬时 `WINDOW_CHANGED`（主批 67/99 中断，单跑复验 99/99 PASS）。第 1 轮因锁屏作废（16 条 INVALID，`core-batch/`），第 2 轮 `caffeinate` 包裹后 0 INVALID。反向必红证据 `.local/acceptance/2026-12-06-stale-oracles/`（git 外） |
| archived | 否：待归档 | 〔待归档〕 |

未发生项写「否」/「不适用」+ 原因，不留空；失败项按四类归因，不混算。

### 归档后记录（2026-12-07）

- 合并与推送：分支 tip `1bd4a1c7` 合并进 master（合并提交 `dcf53fed`），已 push 到 `origin/master`。
- 独立评审：clean / merge 绑 `1bd4a1c7`（三轮评审 + 一次机械确认）。
- 合并前门禁（master `dcf53fed`）：`GATE RESULT: 13/13 PASS（SKIP 0）`，退出码 0；日志 `.local/missions/steer-dec06/gate-quick-master-stale-oracles.log`。
- 归档提交：`01a60327`；包装器输出 `Task status: ✓ Complete`、`Change 'fix-stale-acceptance-oracles-dec06' archived as '2026-12-07-fix-stale-acceptance-oracles-dec06'.`；修链 0 处；
  `openspec-links: PASS（校验 733 条相对链接，全部可达）`。
- `--archived` 审计：`openspec-archive-check: PASS（… 没有 specs/ 增量，无需对账）`，退出码 0，2026-12-07。
- 归档跟踪队列条目已按 backlog 卫生核销删除。
- **评审 INFO 的处置**（第三轮复评提出）：五态表 native PASS 行里「登记为 finding」原本没有可解析指针——现已落成 `docs/backlog.md` 的 `#probe` 条
  「窗口拖拽在本机当前环境不生效」（带下一动作与证据指针）；同句的引用按评审建议精确化：归因证伪出自 `bb44b9ec`（四条候选假设）与 `987a0875`（helper 假设）。
