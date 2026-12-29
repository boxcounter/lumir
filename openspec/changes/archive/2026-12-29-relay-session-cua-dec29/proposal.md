# Proposal: 原验收执行器经转接驱动借用会话的 computer use 授权

- 日期：2026-12-29
- 角色：Alex Lee（裁决），AI agent（起草）

## 节点 1：批准依据

- 2026-12-29 10:10 Alex 采纳四条：取消逐场景最少动作白名单、改为按操作类型统一允许（在专用测试实例与合成数据内）；
  交接期间允许专用测试版切前台、使用系统鼠标键盘；允许为专用测试版重新发起一次应用访问申请；
  允许对本轮自己启动且核实身份的专用测试实例发终止信号模拟崩溃。
- 2026-12-29 晚 Alex 逐项确认：采用转接方案；转接闸口只放行验收测试版与系统通知中心；
  删除「会话入口」及其逐场景白名单；测试版统一用固定标识，不再每次构建随机标识。

## Why

真机验收执行器（`scripts/acceptance/run.mjs`）自己不会点鼠标，它通过一个「驱动」把 8 个动作
（列应用、读窗口、按键、点击、打字、设值、滚动、次要动作）交给桌面控制能力。两条既有通道都走不通或太慢：

1. **独立驱动**（执行器另起一个命令行版 harness 进程）在 2026-12-25 随 harness 升级停住：套件的
   版本漂移保护拒跑（实测记录到期），而当时的会话判断「另起进程自动放行应用控制」不在授权范围内，没有去重测。
   证据：`.local/reports/dsh-cause-20261226.NgZDNf/原生验收中断的根因.md`。
2. **会话入口**（`scripts/acceptance/session.mjs`）改为由会话直接执行，但每个场景要单独审核、单独写
   白名单与操作代码，四天只放开 35/437 个场景。它把「场景级授权」写进了代码，与 10:10 的新授权口径冲突。

## What Changes

1. **转接驱动**：执行器侧 `relay-bin.mjs` 充当原来的「手」。驱动动作程序照旧在执行器侧进程里跑，程序里对
   computer use 能力的每次方法调用经本机 Unix 套接字转成一次原语调用，交给会话侧的 `relay-host.mjs` 在
   真实对象上执行；应用 / 窗口对象编码成引用，截图按路径回传，结果原样送回。会话不执行驱动发来的代码。
   调用逐条串行执行（并发会互相作废快照），每条带超时。执行器、场景文件、判据、跑道规划一字不改。
2. **目标闸口**（`relay-guard.mjs`）：接收端在调用之前核对目标，只放行两类——
   执行器声明的验收测试版（其 `.app` 的 bundle id 必须以 `com.lumir.app.acceptance` 开头，且进程身份
   与声明路径一致），以及通知链路要读的系统界面进程（通知中心、菜单栏宿主）。日常版、密码管理器、聊天工具
   等其余应用，以及未放行的顶层方法（启动应用等）一律拒绝。系统界面目标只放行读取与点击
   （点通知条目与菜单栏时钟项），不打字、不设值、不按键。
3. **删除会话入口**：`session.mjs`、逐场景白名单、会话驱动、准入与隔离夹具及其测试与文档；
   `LUMIR_CU_AGENT` 开关没有消费者，一并删除。
4. **测试版统一固定标识**：删除 `--session` 随机标识构建路径，测试版固定为 `com.lumir.app.acceptance`
   （登记 LaunchServices，通知点击能路由回测试版）。
5. **文档**：套件 README 与该 harness 的附录写转接用法；主干不写 harness 专有名词。

## Non-goals

- 不改产品代码、场景文件、判据、跑道规划与能力清单的口径。
- 不做安装版暂停：日常版在场时前台跑道照旧拒跑。
- 不读真实笔记，不改系统设置，不自动强退，不把会话授权当作独立驱动的能力。
- 不解决「打包版没有开发探针」那 22 个场景的运行环境问题（另议）。

## Impact

仅测试工具与流程，零产品规格增量。

- 机器门禁：`scripts/acceptance/check-suite.sh` 纳入 `relay-guard.test.mjs` 与 `relay-host.test.mjs`，
  每条放行判据配判红的反例（日常版 pid、产品 id、近似 id、清单外 pid、未放行方法、hello 之前执行）。
- 真机证据：首批批次读数与闸口统计（放行 / 拒绝计数），待日常版退出后补齐。
- 已知边界：单条动作程序上限 50 秒（驱动按工具给）、接收端单次调用上限 60 秒；程序超时后不再向会话发调用；
  会话中断即转接中断；闸口不替代宿主对应用访问的许可。

## 节点 2：归档记录

### 归档前：2026-12-29

| 状态 | 值 | 证据指针 |
|---|---|---|
| implemented | 是 | 分支 `dsh-6053efb3-797d` tip `8a3d8f0`（转接驱动、目标闸口、会话入口删除、固定标识构建；未合并，归档提交只落本分支） |
| released | 否 | 本批不打包 |
| machine PASS | 是 | `scripts/gate.sh quick` → `GATE RESULT: 17/17 PASS（SKIP 0，沿用 0）`，退出码 0；`node scripts/acceptance/run.mjs --check` → `场景静态校验通过（437 个）`，退出码 0 |
| native PASS | 是 | 见下文第 4 条的 `status.txt` 指针 |
| archived | 是 | 归档提交 `ccb9c7c7`；`--archived` 读数见归档后段 |

1. **方案已批准**：见本提案「节点 1：批准依据」——Alex 2026-12-29 10:10 采纳四条；同日晚上逐项确认采用转接方案、闸口只放行验收测试版与系统通知中心、删除会话入口及其逐场景白名单、测试版统一固定标识。实施期没有超出该范围的静默扩 scope。
2. **独立评审**：非作者 reviewer（`review-branch`）在第二轮 verdict 之后只读复核了最后两处改动（729 的 busy 窗口与前置断言、系统界面句柄缓存挪到模块作用域），结论为「上一轮 verdict 的 P1 与 P2 全部收口，tip `8a3d8f0` 可按 clean / merge 放行归档」，余下 P3 不阻断。评审绑定 tip `8a3d8f0`；结论经 agent 消息送达，未另落盘评审文件。复核时 reviewer 另跑 `node scripts/acceptance/run.mjs --check`（437 场景，退出码 0）与 `bash scripts/acceptance/check-suite.sh`（633 tests，0 fail，退出码 0）。
3. **tasks**：8 项全部勾选（1.1–1.2、2.1–2.6），无放弃项。
4. **门禁与真机证据**：
   - 机器：`scripts/gate.sh quick` → `GATE RESULT: 17/17 PASS（SKIP 0，沿用 0）`，退出码 0（含 docs-check 与 openspec-validate 两项）。本 change 只动 `scripts/acceptance/**`、`docs/` 与 `openspec/`，未动 `src/**` 与 `tests/visual/**`，视觉档不适用。
   - 真机：证据已从 worktree 拷到 git 外的主仓 `.local/`，目录 `/Users/boxcounter/Code/Boxcounter/lumir/.local/acceptance/2026-12-29-r2/`（原目录 `/Users/boxcounter/Code/Boxcounter/lumir/.agents/worktrees/dsh-6053efb3-797d/.local/acceptance/2026-12-29-r2/`）。
     - 固定标识测试版的后台跑道：`48-vault-registry-migration/status.txt` = PASS。
     - 七个气泡场景 `76-harness-usage`、`87-harness-ctx-warn`、`131-harness-cache-session`、`132-harness-cache-dilution`、`133-harness-cache-write`、`155-harness-ctxpop-tokens`、`232-harness-ctxpop-width`：各自 `status.txt` = PASS。
     - `729-harness-lazy-restore-current-busy/status.txt` = PASS（夹具延迟回到 30000 ms、点 B 之前加「停止钮在场」前置断言之后）。
     - `1347-cron-script-write-outside-vault/status.txt` = PASS。
   - 闸口统计：1347 批次 1174 次转接调用、闸口放行 290、拒绝 0。**这条读数是会话现场读数**——`relay-host.mjs` 的 `stats()` 是内存计数、不落盘，当前没有可 `ls` 的日志指针；可复核的落盘指针是 `relay-host.test.mjs` / `relay-guard.test.mjs`（每条放行判据配判红反例）与上面的 `status.txt`。
   - 同一 `summary.md` 索引里另有 3 个 FAIL 场景（`54-bare-url-cmd-click`、`252-harness-activity-presence`、`213-cron-startup-notification`），不属本 change 声明的验收面，本记录不声称它们通过。
5. **规格对账（归档前读数）**：零 delta（`.openspec.yaml` 的 `skip_specs: true`，纯测试工具与流程）。`scripts/openspec-archive-check.mjs` 门禁模式随 docs-check 通过（`docs-check: PASS（… 归档对账无静默丢段 + 归档队列齐备 …）`）；`npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` → `Totals: 44 passed, 0 failed (44 items)`，退出码 0；`docs/backlog.md` 归档跟踪队列里本 change 恰好一条。

机器 + 独立评审放行（本节要件），未命中「必须找 Alex 的例外类别」。

### 归档后：2026-12-29 22:55 CST

- 归档提交 `ccb9c7c7`（归档目录 `openspec/changes/archive/2026-12-29-relay-session-cua-dec29/` 与原活跃目录的删除同批提交；本 change 零 delta，living spec 无改动）。
- `node scripts/openspec-archive.mjs relay-session-cua-dec29` 退出码 0：`Task status: ✓ Complete`、`Change 'relay-session-cua-dec29' archived as '2026-12-29-relay-session-cua-dec29'.`。
- 修链与门禁读数：`归档后修链 0 处（扫过 2 篇 Markdown / 0 条相对链接）`；`openspec-links: PASS（校验 842 条相对链接，全部可达）`；`openspec-archive: lumir skill 无变化`；`openspec-archive: PASS（归档完成，仓内相对链接门禁绿）`。
- `node scripts/openspec-archive-check.mjs --archived relay-session-cua-dec29` 退出码 0：`openspec-archive-check: PASS（openspec/changes/archive/2026-12-29-relay-session-cua-dec29 没有 specs/ 增量，无需对账）`。
- `docs/backlog.md` 归档跟踪队列里本 change 的条目随归档核销删除。
