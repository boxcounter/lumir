# Proposal: 常驻内存回到门禁内——公式库懒加载、首启面不再独占合成层

- Change ID: trim-resident-memory-jan01
- 日期: 2027-01-01
- 角色: Alex Lee（评审/裁决），AI agent（起草）

## 节点 1：批准依据

Alex 2026-12-31 委托本专项：「修好是定位到根因，根据根因来设计解决方案……如果是有改进的空间、优化的空间，那我们就优化。」并授权「开始吧，按这个计划做」。本 change 只做查到的两处可优化点，不改门禁阈值、不改合同值、不换测量口径——这三件按计划留给 Alex 另定。

## Why

本机 `scripts/gate.sh all` 的 perf-thresholds 因常驻内存超阈（250MB）必红：12-30 读数 262.06MB，12-31 读数 264.72MB。拆账结果（证据目录 `.local/reports/resident-memory-dec31/`，探针 `probe.mjs` 逐进程同时记 RSS 与 phys_footprint）：

- **测量对象是首启画面**。perf 夹具不带 `last_vault`，app 每次都按首启启动，首启面一直留在屏上。
- **首启面让页面进程多占一层整窗图形内存**。按提交二分（同机、同夹具、footprint 读数同版本跨次差 ≤1MB）：11-26 首启引导合并前后，WebContent 的 graphics footprint 18MB → 36MB，合计 footprint 约 +20MB。首启面用 `position: fixed` 盖住整窗；改成 `absolute`（几何相同）即回到 18MB，隐藏 `#app` 无效。
- **主包急加载了公式库**。KaTeX 打进主 chunk，启动即解析执行，即使文档里没有公式。实验把它换成空壳：RSS −45MB、footprint −19MB。
- 另两块可省但不在本批：代码大纲用的 8 个 lezer 解析器（footprint 约 −6MB）、代码块着色用的 legacy-modes（约 −3MB）。

其余增长属功能本身（编辑器、harness 面板等）。本机比 CI 高约 40MB 是机器差异：本机多一个 WebKit GPU 进程、主进程 RSS 更大，WebContent 两边相近。

## What Changes

- **KaTeX 懒加载**（editor-live-preview）：首个公式要渲染时才加载库；加载完成前公式按原文显示（无失败样式、不报错），加载完成后装饰层重建一次，换成渲染结果。加载失败按原文显示并记一条分类诊断，下次渲染重试。
- **首启面改 absolute 定位**（app-startup）：只改首启模式；非首启启动面不变。
- 不改门禁阈值、合同值与测量口径。

## Non-goals

- 不改 250MB 门禁阈值、不改 ADR 0002 的 200MB 合同值、不把门禁换成 footprint 口径。
- 不做 lezer 解析器与 legacy-modes 的懒加载（候选，另立项）。
- 不改首启面的外观与行为。

## Impact

- 影响的 specs：editor-live-preview（公式渲染时机）、app-startup（首启面定位口径）。
- 影响的代码：`src/preview/math.ts`、`src/preview/livePreview.ts`、`src/startup-surface.css`、`tests/visual/scenes/math.spec.ts`。
- 关联约束：ADR 0002 §6 性能合同（常驻内存）。公式首次出现时多一次异步加载（本地 chunk，约 260KB）。
- 已知观感：块级公式首次加载时先显示多行原文、就绪后换成一行渲染结果，高度会变一次；只在本次运行第一次遇到公式时发生。

## 读数（本机，同一夹具，5 样本取 max）

| 版本 | RSS max | footprint |
|---|---|---|
| master 7b4927d3 | 260–273MB | 145MB |
| 本 change | 226–227MB | 127MB |

## 节点 2：归档记录

机器 + 独立评审放行（openspec-workflow「节点 2」五要件）。

**归档前（五要件）**

1. 方案已批准：Alex 2026-12-31「修好是定位到根因，根据根因来设计解决方案……有优化的空间，那我们就优化」；「开始吧，按这个计划做」。
2. 独立 reviewer：非作者 reviewer 四轮：r1 changes-requested → r2、r3、r4 均 clean / merge，末轮绑定 tip fb54b8a9（主仓 `.local/reviews/trim-resident-memory-jan01-r1.md` … `-r4.md`）。
3. tasks：全部勾选。
4. 门禁与真机：见下表 machine PASS / native PASS。
5. 规格对账：`node scripts/openspec-archive-check.mjs` 门禁模式 PASS；`validate --all --strict` PASS；归档跟踪队列恰一条（docs-check）。

| 状态 | 值 | 证据指针 |
|---|---|---|
| implemented | 是 | 合并提交 b4e5c669（分支 tip fb54b8a9） |
| released | 否 | 本批不打包 |
| machine PASS | 是 | gate all at f65312ab：`GATE RESULT: 26/26 PASS（SKIP 0，沿用 0）` 退出码 0（主仓 `.local/reports/resident-memory-dec31/gate-all-br3.log`）；fb54b8a9 quick `GATE RESULT: 17/17 PASS（SKIP 0，沿用 0）` 退出码 0（`gate-quick-fb54b8a9.log`）；远端 docs-check / visual / perf 均 success（runs 53026544855 / 53026544873 / 53026544882） |
| native PASS | 是 | 真机：公式渲染、首启面，2027-01-01 08:58 PASS（主仓 `.local/acceptance/2027-01-01-trim-resident-memory/status.txt`） |
| archived | 是 | 归档提交 82ed5474；`--archived` PASS（2027-01-01） |

**归档后**

- 归档提交：82ed5474。
- 包装器输出：`app-startup` 与 `editor-live-preview` 各 `+ 1 added`；`归档后修链 0 处`；`openspec-links: PASS`；`openspec-archive: lumir skill 无变化`。
- `--archived`：`openspec-archive-check: PASS（…：0 条 MODIFIED，对比 0 段；人工恢复 0 段，声明认领 0 段）`，2027-01-01。
