# Proposal: 真机验收按场景分「后台可跑 / 必须前台」两条跑道

- Change ID: background-acceptance-lanes-dec20
- 日期: 2026-12-20
- 角色: Alex Lee（评审/裁决），AI agent（起草）

> **立项授权（2026-12-20，Alex 原话）**：「好，请你起草提案」。

## Why

真机验收套件现在每跑一个场景都要独占前台：测试实例启动即抢焦点，键盘步骤前套件主干再用 AXRaise / System Events 抢一次，滚动、粘贴等走 CGEvent 的步骤还要求 Lumir 是 key window。后果是：

- Alex 用电脑和跑真机验收互斥：近两周的会话里反复出现「请先别做真机，我要用电脑」「请安排在 XX 点之后」，安装版也要被暂停；
- 多个会话共用一台机器，真机只能串行排队，并且曾因前台被 Alex 的操作抢走，整轮读数作废。

2026-12-20 在 DSH 0.3.0-rc.4 上实测（证据：`/Users/boxcounter/Code/Boxcounter/lumir/.local/probes/2026-12-20-cua-background/README.md`，git 外）：Lumir 在后台、前台保持别的 app 时，

- **生效**：往已聚焦的编辑器打字、按键（如 ⌃E）、无障碍「按下」动作（点文件树按钮会切文档并把焦点给新编辑器）；全程前台不变；
- **不生效**：后台鼠标点击（点正文移光标、点文件树）、直接写选区（`selectText`）——工具报「已发送」，界面没变化。

所以「全部场景改后台」做不到，但只用键盘与无障碍动作的场景可以后台跑。粗统计 408 个场景里约一半不含坐标点击、拖拽、滚动、悬停、双击等指针步骤（只是正则粗筛，准确数以 tasks §1 的逐场景归类为准）。

## What Changes

1. **逐场景归类**：每个场景声明跑道 `lane: background | foreground`（缺省 `foreground`，不改变现状）。判据是动作表：只含键盘、文本输入、无障碍按下 / 设值、文件与配置动作、读树 / 截图的，可标 `background`；含坐标点击、拖拽、滚动、悬停、双击、右键、CGEvent 通道、IME、`focusWindow`（`click: true`）的，必须 `foreground`。归类由脚本按动作表生成并单测钉住，不靠手标。
2. **后台跑道的运行方式**：`background` 场景启动测试实例时不抢焦点（窗口 `focus: false`、后台拉起），不调用 `tryForeground`；聚焦改用无障碍「按下」动作建立（例如按下文件树里目标文件），再用后台键盘输入。驱动在这条跑道上不调用 `app.activate()`。
3. **前台不变量变成可判定的断言**：后台跑道的每一步记录「前台 app 是否变化」；一旦变成 Lumir，该场景判 INVALID（环境项，不是产品 FAIL），证据里写明是哪一步。这样「后台跑道不打扰 Alex」由机器保证，而不是靠约定。
4. **调度**：`run.mjs` 新增 `--lane background|foreground|all`（缺省 `all`，先跑后台、再跑前台）。后台跑道不受「Alex 正在用电脑」限制，可以与 Alex 使用电脑并行；前台跑道沿用现有的机器窗口申报与锁。
5. **验证**：同一批后台场景在「Lumir 前台」与「Lumir 后台、前台为别的 app」两种条件下各跑一次，读数一致才算通过；core 批整体不得新增 FAIL / INVALID。

## Non-goals

- **不改产品代码**（`src/**`、`src-tauri/**`），不改任何场景的断言内容；场景文件只加 `lane` 声明。
- **不把指针类步骤搬到后台**：后台鼠标点击实测无效，本 change 不尝试绕过（不引入系统鼠标、不用脚本合成输入）。
- **不改安装版暂停规则**：前台跑道仍按现有「安装版显式暂停」通道；后台跑道是否还需要暂停安装版，在 tasks §4 实测后再定，不预设。
- **主干保持 harness 无关**：「后台可投递哪些动作」是能力侧的事实，落在 DSH 驱动与 DSH 附录；主干只认「驱动声明支持后台跑道」这个能力位。不支持的驱动（如 KimiCU）所有场景照旧走前台。

## Impact

- 影响的 specs：无产品行为变更（与此前驱动类 change 同口径，不写 spec 增量）；AI 入口：豁免，理由是只改验收工具链、与 Lumir 用户可见功能无关。
- 影响的文件：`scripts/acceptance/run.mjs`、`scripts/acceptance/lib/**`（启动与前台纪律、跑道调度）、`scripts/acceptance/drivers/dsh/**`（跑道能力位、后台分支）、`scripts/acceptance/scenarios/*.md`（只加 `lane`）、`scripts/acceptance/README.md`、`docs/process/harness/dsh.md`（computer use 能力口径更新到 0.3.0-rc.4）。
- 风险：后台跑道可能出现「前台跑道下 PASS、后台跑道下假红」的保真差异——由 What Changes 第 5 条的双条件对照抓住，差异场景退回 `foreground`。
- 真机：实现与验证需要真机，后台跑道段落按设计不占前台；前台对照段落需要申报机器窗口。

## 节点 2：归档记录（实现完成后填写）

〔待实现〕