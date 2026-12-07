# Proposal: 窗口拖拽类断言失败按「环境受限」记 INVALID（运行内控制拖拽判定环境）

- Change ID: classify-window-drag-env-invalid-dec07
- 日期: 2026-12-07
- 角色: Alex Lee（评审/裁决），AI agent（起草）

> **节点 1 通过（2026-12-07，Alex 原话）**：「按推荐。」——取选项 B（运行内同窗控制拖拽），
> 残余盲区（无法区分「环境不能拖拽」与「整条 Lumir 标题栏拖拽区都坏」）接受，不做 C（非 Lumir 原生窗口控制）。

## Why

验收场景 39 的「窗口位置随拖拽移动（Δ ≥ 8pt）」在本机恒判红（DSH 驱动下 2026-12-07 四跑全 Δ=(0,0)；
core 批 35 PASS + 2 FAIL，39 是其一，见 `.local/acceptance/2026-12-07-stale-oracles/report.md`）。诊断
（`openspec/changes/archive/2026-12-07-fix-dsh-driver-drag-fidelity-dec07/design.md`）已逐条证伪候选假设并坐实：
**不是 DSH 驱动缺陷、不是 `lib/**` 判定语义缺陷、不连 DSH 驱动同样复现**；本机当前环境下套件的合成鼠标拖拽
不触发原生窗口拖拽，根因未定、产品侧未排除（Safari 对照未落盘）。

Alex 已裁（2026-12-07「可以。」，`docs/specs/standing-decisions.md`）：该类断言的失败 SHALL 记为 INVALID
（环境无效）而非 FAIL。本 change 落地这条裁决，设计两件事：**如何识别窗口拖拽类断言**、**如何判定环境不能做原生窗口拖拽**。

## What Changes

1. **识别窗口拖拽类断言**：`expect.window.moved === true`（合成拖拽引起的原生窗口位置移动）就是窗口拖拽类断言。
   当前唯一受害者是场景 39（`scripts/acceptance/scenarios/39-titlebar-identity.md` 的「标识块上按下拖拽窗口成立」）。
   它与 `window.width/height`（resizeWindow 调尺寸）、与文件树 / 文本选区拖拽（`do: drag` 后断言 DOM 或选区，
   不落 `window.moved`）分开。
2. **运行内控制拖拽判定环境（选项 B）**：当 `window.moved: true` 判红时，套件在同一 Lumir 窗口标题栏的
   **已知可拖点**上补一次控制拖拽（与目标拖拽同一条 CGEvent 通道，`lib/drive.mjs` 的 `injectDrag`），
   读拖拽前后窗口矩形，按控制点是否移动分类：
   - 控制拖拽**也没动**（Δ<8pt）→ 环境不能做原生窗口拖拽 → 整场记 **INVALID**（抛 `InfraError`，理由 + 控制读数落证据）。
   - 控制拖拽**动了**（Δ≥8pt）而目标点没动 → 环境能拖、目标点被阻断 → 记 **FAIL**（产品回归：标识块阻断拖拽，不被环境归类掩盖）。
3. **控制点由场景声明**：`window: { moved: true, control: { x, y, dx, dy } }`；静态校验强制「`moved: true` 必带 `control`」。
   控制点是场景作者知道的标题栏空区（非标识块、非阻断元素），其「确为可拖点」由反向必红 + 可视化不变量 +
   交叉 harness（KimiCU 复跑）共同钉住。
4. **证据**：INVALID 的 `status.txt`/`steps.md` 必须带「目标 Δ、控制 Δ、控制点、拖拽向量、控制拖拽自报（cursor 前后）」。

## Non-goals

- **不改产品代码**（`src/**`、`src-tauri/**`）。
- **不改驱动**（`scripts/acceptance/drivers/dsh/**`）：判定落在 `lib/**`，与 harness 无关——控制拖拽走 CGEvent，
  与被判红的断言同一条通道，不经过驱动的 8 个工具（`lib/cu.mjs` 的端口面，`drivers/dsh/driver.mjs` 的 `TOOL_NAMES`）。
- **不处理 `window.moved: false`**：当前零场景使用；环境不能拖拽会让 `moved: false` 假绿（窗口本来就不动），
  是另一个独立问题，不在本 change。
- **不碰场景 159 的瞬时 `WINDOW_CHANGED` 重试**（另一个 worker 负责）。
- **不改拖拽注入本身**：`injectDrag` / `cgevent-click.swift` / 8 个驱动工具一字不动。

## Impact

- 影响的 specs：无（零产品行为变更，`.openspec.yaml` 用 `schema: spec-driven` + `skip_specs: true`）。
- 影响的文件：`scripts/acceptance/lib/execute.mjs`（`window.moved` 分支 + 静态校验 + 纯函数判据）、
  `scripts/acceptance/lib/*.test.mjs`（反向必红单测）、`scripts/acceptance/README.md`（新 `control` 字段与判定口径）、
  `scripts/acceptance/scenarios/39-titlebar-identity.md`（补 `control`）、`docs/backlog.md`（删 `#fix` 条）、
  `docs/specs/standing-decisions.md`（「实现尚未落地」注记改指本 change）。
- 关联约束：硬规则「harness 无关」——主干 `lib/**` 不出现 harness 专有名词，控制拖拽是 CGEvent（与拖拽注入同源）；
  REVIEW.md「证据要落成可 `ls` 的文件」条——控制读数写进 `steps.md`。

## 「验收全绿」在改后是什么

改后 `--batch core` 的**全绿 = 零 FAIL 行**。场景 39 不再是 FAIL：在本机当前环境（合成拖拽不移动原生窗口）下它记
**INVALID**（`status.txt = INVALID`，理由 + 控制读数落在 `steps.md`），在拖拽可用的环境记 **PASS**。
INVALID 是「本次运行环境受限、读数不用于判产品缺陷」的显式状态（退出码 2，既有语义），不是产品失败；
复跑于拖拽可用的环境即得到产品判决（PASS / FAIL）。INVALID 行 MUST 带理由与控制读数（见 `design.md` 的证据格式），
不许只有一句「环境无效」。

## 反向必红（每条新判据必须先红后绿）

新判据是「控制拖拽分类」这一条（判据本体抽成纯函数，见 `design.md`）。逐条反向必红：

1. **FAIL 分支反向必红**：构造「控制拖拽动了（Δ≥8pt）而目标点没动」的输入，整场必须判 **FAIL** 而非 INVALID——
   这条证明分类没有退化成「恒 INVALID」（退化会永久掩盖产品回归）。
2. **INVALID 分支反向必红**：构造「控制拖拽也没动（Δ<8pt）」的输入，整场必须判 **INVALID** 而非 FAIL——
   这条证明分类不是「恒 FAIL」（即当前被改掉的行为）。
3. **证据必带读数反向必红**：INVALID 记录里若缺「控制 Δ / 控制点 / 自报」任一字段，该断言判红。

两条分支都要先造一个必须让新判据 FAIL 的输入实测判红，再恢复输入判绿；读数落证据（口径见
`docs/process/openspec-workflow.md`「新断言的反向必红」）。

## 已裁决

- **B 的残余盲区**（原「待 Alex 裁决」唯一价值取舍）：Alex 2026-12-07 裁「按推荐。」——取 B，接受残余盲区
  （无法区分「环境不能拖拽」与「整条 Lumir 标题栏拖拽区都坏」），不做 C（非 Lumir 原生窗口控制）。
  盲区用「交叉 harness（KimiCU 复跑控制点）+ 文档声明」兜底；若将来该盲区真正命中，再升级到 C。

（其余均为技术细节，不构成价值裁决。）

## 节点 2：归档记录（实现完成后填写）

口径见 `docs/process/openspec-workflow.md`「状态分列」与「失败与 finding 归类」；
五要件与归档后强制完成步骤照 workflow 正文逐条填写。

| 状态 | 值 | 证据指针 |
|---|---|---|
| implemented | 是 | 分支 tip `d8653910`，合并 `c449b4bf` |
| released | 否：本批不打包 | 验收套件改动，不进安装包 |
| machine PASS | 是 | 合并后 quick `GATE RESULT: 13/13 PASS（SKIP 0）` exit 0（`/Users/boxcounter/Code/Boxcounter/lumir/.local/acceptance/2026-12-07-drag-d8653910/gate-quick-merged.log`）；visual 见下文归档前第 4 条；lib 单测 357/357 |
| native PASS | 是（39 为 INVALID，按本 change 口径非 FAIL） | 合并后 core 批 36 PASS + 0 FAIL + 1 INVALID（`/Users/boxcounter/Code/Boxcounter/lumir/.local/acceptance/2026-12-07-core-merged/summary.md`）；39 `status.txt` = INVALID（`/Users/boxcounter/Code/Boxcounter/lumir/.local/acceptance/2026-12-07-core-merged/39-titlebar-identity/`） |
| archived | 是 | 归档提交 `0ba0e22a`；`--archived` 2026-12-07 21:56 PASS（没有 specs/ 增量，无需对账） |

未发生项写「否」/「不适用」+ 原因，不留空；失败项按四类归因，不混算。


**归档前（五要件）** — 2026-12-07：

1. **方案已批准**：节点 1 Alex 2026-12-07「按推荐。」（选项 B，接受残余盲区，不做 C）；实现期唯一的范围调整是场景 39
   把拖拽步骤移到末步（真机复跑发现 INVALID 会中止后续主题步骤），属 oracle 编排，不改判定语义。
2. **独立 reviewer clean / merge**：r3 clean / merge 绑 `d8653910`（`.tower/comms/reviews/review-test-classify-window-drag-env-invalid-dec07-r3.md`）；
   r1（`81a04c86`）p2-2items：控制 Δ 证据测试无区分度、控制点无机器判据；r2（`b9394e85`）p2-2items：裁决原话被改写、
   前台丢失证据不全——均已返修并经 r3 逐条变异复核。
3. **tasks**：全部勾选。
4. **门禁与真机**：quick 见上表；visual `GATE RESULT: 15/15 PASS（SKIP 0）` exit 0（master `c449b4bf`，visual-regression 1553s，`/Users/boxcounter/Code/Boxcounter/lumir/.local/acceptance/2026-12-07-core-merged/gate-visual.log`，未更新基线）；真机：worktree tip `d8653910` 单跑 39 = INVALID（18 PASS，
   `/Users/boxcounter/Code/Boxcounter/lumir/.local/acceptance/2026-12-07-drag-d8653910/`），合并后 core 批同口径（上表）；159 PASS 99/99（同批）。
   归类：39 的 INVALID 属「环境 INVALID」（同窗控制拖拽也不动），不计产品 FAIL。
5. **规格对账**：零 delta（`skip_specs: true`）；`validate --all --strict` 与 docs-check（含 archive-check、归档队列唯一条目）随 quick PASS。

**归档后**：归档提交 `0ba0e22a`（2026-12-07）；包装器输出 `Task status: ✓ Complete` / `archived as '2026-12-07-classify-window-drag-env-invalid-dec07'`；
归档后修链 0 处（扫过 3 篇 Markdown / 0 条相对链接），`openspec-links: PASS（校验 733 条相对链接，全部可达）`；
`--archived classify-window-drag-env-invalid-dec07` 21:56 输出 PASS（没有 specs/ 增量，无需对账）。

本表只覆盖五态；workflow「归档记录要求」的两段仍须写进本节：归档前列五要件事实与指针，
归档后列归档提交 hash、包装器输出、修链读数与 `--archived` 读数。只填表不等于完成归档记录。
