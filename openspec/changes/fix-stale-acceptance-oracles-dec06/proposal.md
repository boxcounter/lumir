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
- 依赖：跑批验证需要 DSH 驱动，而驱动在 `feat/harness-agnostic-driver-dec06` 上、尚未合并进 master——先做改写与静态校验，
  跑批验证等解耦合并后 `git merge master` 再做。
- 关联约束：验收场景的维护权（AGENTS.md「新功能 mission 必须附带新增/更新验收场景」）；oracle 缺陷按
  `docs/process/openspec-workflow.md` 的四类归因**不计产品 FAIL**。

## 节点 2：归档记录（实现完成后填写）

口径见 `docs/process/openspec-workflow.md`「状态分列」与「失败与 finding 归因」；
五要件与归档后强制完成步骤照 workflow 正文逐条填写。

| 状态 | 值 | 证据指针 |
|---|---|---|
| implemented | 否 | 〔待实现〕 |
| released | 不适用 | 本批不打包 |
| machine PASS | 否 | 〔待跑门禁〕 |
| native PASS | 否 | 〔待跑批验证：依赖解耦 change 合并〕 |
| archived | 否：待归档 | 〔待归档〕 |

未发生项写「否」/「不适用」+ 原因，不留空；失败项按四类归因，不混算。
