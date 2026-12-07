# Proposal: DSH 驱动保真的两处缺陷——窗口拖拽不生效与 WINDOW_CHANGED 瞬时错误

- Change ID: fix-dsh-driver-drag-fidelity-dec07
- 日期: 2026-12-07
- 角色: Alex Lee（评审/裁决），AI agent（起草）

> **立项授权（2026-12-07，Alex 原话）**：「设」——同意立项并设 11:32 的真机窗口提醒。
>
> **节点 1 通过（2026-12-07，Alex 原话）**：「批准。」
> 实现按 `tasks.md` 开工；真机探针只在 Alex 指定的窗口 **11:32–13:25** 内跑，且只做诊断、不改行为。

## Why

DSH 驱动（`scripts/acceptance/drivers/dsh/`，已随 `harness-agnostic-driver-dec06` 合并）有两处保真问题：

1. **窗口拖拽不生效（疑似确定性缺陷）**：验收场景 39 的「窗口位置随拖拽移动（Δ ≥ 8pt）」在 DSH 驱动下
   2026-12-07 跑了 **4 次全部 Δ=(0,0)**（core 批 + 单跑复验 + 另两次），而 KimiCU 同日同代码 **PASS**。
   拖拽自报 `mode=5 target=128,61 cursor_before=386,198 cursor_after=248,101 frontmost=lumir`——指针动了、
   窗口没动。已由归档补记 `de8bb94c` 把归因从「间歇未归因」更新为「疑似 DSH 驱动拖拽通道保真缺陷，待查」。
   注意：DSH 侧曾有一轮（r6）通过，所以「疑似 / 待查」是恰当措辞，**不要**当成已坐实。
   另：REVIEW.md 记过一条产品侧成因（「标题栏内元素上的 mousedown preventDefault 会静默打断窗口拖拽」），
   但今天 KimiCU 绿 ⇒ **无证据指向该产品侧成因，但未排除**（见 `design.md`）。
2. **瞬时 `WINDOW_CHANGED`**：场景 159 在 core 批里 67/99 处中断（`ToolCallError: WINDOW_CHANGED: Window moved or resized during capture; observe again`），
   单跑复验 99/99 PASS。shim 已对 AX 读 `-25201` 做 4 次 × 400ms 重试，但 `WINDOW_CHANGED` 没有同档处理。

后果：DSH 驱动下 core 批拿不到全绿（39 恒红），而驱动是 steer 之后所有真机验收的基础设施；
不查清楚就会一直挂在「已知项」里，直到有人误以为它是环境问题。

## What Changes

1. **诊断探针（tasks §1，先做）**：在 DSH 驱动下逐步重放 39 的拖拽步骤，每步取 AX + 截图，定位窗口不动的原因。
   候选假设（逐一证伪，不预设结论）：
   - 拖拽落点不在标题栏 drag region（AX 命中测试：落点处的元素是什么）；
   - 拖拽开始时窗口非 key / 非 main（`AXMain` / focused 读数）；
   - shim 前序步骤（`app.activate()` / 悬停 / 点击走 `invoke`）留下的指针或窗口状态与 KimiCU 不同；
   - 套件自己的 CGEvent 通道（`mode=5`）在 DSH helper 已在场时的相位差异。
   探针 MUST NOT 改任何行为；结论写进 `design.md` 或本 change 的诊断记录。
2. **窗口拖拽的修法**：按探针结论修 shim（若定位到 shim 缺陷）；若定位到需要改 `lib/**` 或产品代码，停下报告，另行裁决。
3. **`WINDOW_CHANGED` 有界重试**：shim 对该错误加一档有界重试（与 AX 读 `-25201` 同档：4 次 × 400ms），
   配反向必红单测（去掉重试必须判红）。
4. 复跑 39 与 159 各 3 次 + 一次 core 批，确认 39 转绿、无新增 INVALID。

## Non-goals

- **不改产品代码**（`src/**`、`src-tauri/**`）。
- **不改任何断言 / 场景 / fixture**（陈旧断言的修理由 `fix-stale-acceptance-oracles-dec06` 承担）。
- **不改 `lib/**` 的判定语义**；若探针结论指向 `lib/**`，停下报告。
- **不引入 `useSystemInput`**：本机实测它要求目标是能力侧判定的前台（报 `FOREGROUND_REQUIRED`），会把一次点击变成硬失败。
- **不做 KimiCU 侧对照**（本机无 `kimi-cu`）；对照只读历史证据。

## Impact

- 影响的 specs：无（零产品行为变更，`skip_specs: true`）。
- 影响的文件：`scripts/acceptance/drivers/dsh/**`（探针脚本与可能的修法）、本 change 的 openspec 制品。
- 真机窗口：Alex 指定 **11:32–13:25**；窗口外不做任何真机动作。
- 关联约束：硬规则「harness 无关」；REVIEW.md「证据只在终端跑过，没落成文件或指针已失效」条——探针读数必须落成可 `ls` 的证据。

## 节点 2：归档记录（实现完成后填写）

口径见 `docs/process/openspec-workflow.md`「状态分列」与「失败与 finding 归因」；
五要件与归档后强制完成步骤照 workflow 正文逐条填写。

| 状态 | 值 | 证据指针 |
|---|---|---|
| implemented | 是（诊断完成，无代码改动） | 分支 `fix/dsh-driver-drag-fidelity-dec07`；结论与证据见 `design.md`；探针证据 `.local/acceptance/2026-12-07-dsh-drag-probe/`（git 外） |
| released | 不适用 | 本批不打包 |
| machine PASS | 是 | 轻量校验全绿（`node --test scripts/acceptance/drivers/dsh/dsh.test.mjs`、`bash scripts/acceptance/check-suite.sh`、`node scripts/acceptance/run.mjs --check`、`openspec validate --all --strict` 钉 `@1.12.0`、`docs-check.sh`）；本 change 不碰产品代码，视觉门禁不适用 |
| native PASS | 不适用 | 诊断型 change：无产品行为可验。39 的**拖拽断言**在本机当前环境恒 Δ=(0,0)，复跑不能作为验收读数（39 另 3 条 FAIL 是版本号文本合并的陈旧 oracle，已由 `fix-stale-acceptance-oracles-dec06` 修掉）（见 `design.md` 与 `tasks.md` 3.1 的放弃理由）；159 的重试方案未实施 |
| archived | 否：待归档 | 〔待归档〕 |

未发生项写「否」/「不适用」+ 原因，不留空；失败项按四类归因，不混算。

### 归档后记录（2026-12-07）

- 合并与推送：分支 tip `af6e497b` 合并进 master（合并提交 `26280b05`）；合并后 backlog 81 行超 80 行硬上限，删除归档跟踪队列内一条历史遗留的多余空行（`09be13b4`，不删任何条目）后回到 80 行。
- 独立评审：clean / merge 绑 `af6e497b`（三轮评审：两条 P1 与 5 条 P2 全部改到位）。
- 合并前门禁（master `09be13b4`）：`GATE RESULT: 13/13 PASS（SKIP 0）`，退出码 0；日志 `.local/missions/steer-dec06/gate-quick-master-fidelity.log`。
- 归档提交：`90cb2940`；包装器输出 `Task status: 5/9 tasks`（未勾的 4 项是 2.1 / 2.2 / 3.1 / 3.2，均已就地写放弃理由）、
  `Change 'fix-dsh-driver-drag-fidelity-dec07' archived as '2026-12-07-fix-dsh-driver-drag-fidelity-dec07'.`；修链 0 处（扫过 3 篇 Markdown / 0 条相对链接）；`openspec-links: PASS（校验 733 条相对链接，全部可达）`。
- `--archived` 审计：`openspec-archive-check: PASS（… 没有 specs/ 增量，无需对账）`，退出码 0，2026-12-07。
- 归档跟踪队列条目已按 backlog 卫生核销删除；`#probe` 条与「待 Alex 裁决」条的指针已同步改指本归档目录的 `design.md`。
- 证据（git 外）：`.local/acceptance/2026-12-07-dsh-drag-probe/`（含 2026-12-07 13:10 / 13:20 的更正横幅与「补做实验与更正」段、`ab-probe-after-helper-stop.log`）。
