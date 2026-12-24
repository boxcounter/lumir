# Tasks: add-cron-cross-vault-run-dec21

> 节点 1：Alex 已于 2026-12-22 采纳，见 proposal 裁决。依赖 `add-cron-task-visibility-dec20` 先归档——
> 它已于 2026-12-23 归档，本 change 的 delta 正文已按归档后的 living 核对。
>
> 每项标注验收通道：**机器** = `cargo test` / `pnpm test` / 视觉门禁 / 静态门禁可判；**真机** = `node scripts/acceptance/run.mjs`
> 在真实 WKWebView 下判；**人工** = Alex 过目。

> 2026-12-24：Alex 对本批分层验收原话「B」。下列勾选包含按裁决结案的例外，不表示缺少的真机结果已通过。
> 主仓 `.local/acceptance/cron-20261224-1940/` 内 `1333/`、`1334/`、`1335/` 各有 `direct-checks.json`；详见同目录 `验收报告.md`。

## 1. 后端：按目标 vault 装配（不读当前 vault）

- [x] 1.1 新增不读 `VaultState` 的 `VaultScope` 构造点：root = 目标 vault 规范化路径；policy = `IgnorePolicy::load`；
      vault_id = 注册表只读查找。**机器**：单测断言构造出的 scope 不触碰 `VaultState`（无 `state::<VaultState>` 调用路径）。
- [x] 1.2 注册表补只读查找稳定 id 的入口（`vault_registry.rs`）；MUST NOT 走 `reconcile_vault`、MUST NOT 写盘。
      **机器**：单测断言查找前后注册表目录逐字节不变。
- [x] 1.3 未登记的目标 vault：不构造 scope、不发起运行、不写注册表、不写 `last_fired`，落 `cron_run_skipped(vault_unregistered)`。
      **机器**：单测。
- [x] 1.4 目标目录不存在 / 不可读、目标 vault 策略文件不可读 / 非法：各落一条可区分的 `cron_run_skipped`。
      **机器**：单测（每个原因一条）。

## 2. 后端：起跑入口与终态回执（不经前端）

- [x] 2.1 无人值守运行的后端起跑入口：接 `cron::handoff` 的运行契约，`Runtime::isolated()` + `start_turn`；MUST NOT 另写
      一套发送 / 装配逻辑。**机器**：单测断言走的是 `start_turn` 这条实现。
- [x] 2.2 守护线程不再为无人值守运行 emit `cron:run`、不再要求主窗口在场；`last_fired` 在起跑被接受时写。
      **机器**：单测。
- [x] 2.3 终态回执由 completion 闭包直接投 `CronMessage::RunResult`；`cron_run_finished` 仍只有守护线程一处产出、
      `cron_run_started` 仍只在交接被接受时产出一次。**机器**：单测（终态唯一产出点的既有测试不得变红）。
- [x] 2.4 点击 / 手动发起的运行保持现状（前端 + 交互会话槽位 + 允许切 vault）。**机器**：既有场景与单测不回归。

## 3. 判定与可派发性

- [x] 3.1 `plan` 去掉 `current_vault` / `frontend_ready` 输入与 `vault_not_current` / 相应 `not_ready` 分支；`busy` 对所有
      无人值守运行一律判。**机器**：替换钉住旧行为的单测，改为「目标非当前 / 无当前 vault 时 `Plan::Handoff`」。
- [x] 3.2 交接前的可派发性检查独立成一步：读注册表 / 目标目录 / 策略文件，MUST NOT 写盘、MUST NOT 写 `last_fired`、
      MUST NOT 改变任务集。**机器**：单测（触发判定仍不读盘）。
- [x] 3.3 `SkipReason` 闭集合扩展 + `logging.rs` 的原因文案同步。**机器**：单测。
- [x] 3.4 拉取触发（启动 / 焦点 / 目标 vault 打开成功）保留：未登记的 vault 被打开一次后，同日下一次拉取触发重新评估
      并运行。**机器**：单测。

## 4. 并发与隔离

- [x] 4.1 同一任务至多一个在途（不变）；不同任务可同时在途；不新增后台运行总数上限。**机器**：单测。
- [x] 4.2 后台运行不占交互 `TurnSlot`、不发 `harness:event`、不参与 steer 收口。**机器**：单测（交互仍可并发 2 轮）。
- [x] 4.3 沙箱逃逸用例进 `cargo test`（macOS 真实 `sandbox-exec`）：以 B 为根的后台运行读 A 的文件、写 A 的文件、
      写 A 的 `.lumir/` 全部以权限错误失败；B 的 deny 路径读不到（错误与「不存在」同形）；B 的 `grants` 授权 A 时才可读
      （A 自己的 deny 仍生效）。**机器**。
      → macOS 真实沙箱与工具回执分别核对：后台装配使用目标库，读写前台库受限，显式只读授权不扩大写权限；
      目标库禁止路径经 `vault_read` / `vault_list` / `vault_search` 的回执与不存在同形。
      证据：主仓 `.local/missions/cron-rejoin-dec24/cross-back-integrator.log` 及同目录 `cron-xproof-dec24/README.md`（反向读数）。
- [x] 4.4 绝不切换当前 vault：一次跨 vault 后台运行前后，`VaultState` 的 root / 世代号 / watcher / graph 不变。
      **机器**（后端断言）+ **真机**（前端 `loadedRoot`、A 的文件树与标签不变）。
      → 后端已过：根、稳定 id、世代、watcher 身份与事件、链接索引摘要均已验证。
      原生直接观察：主仓 `.local/acceptance/2026-12-24/cross-vault-verified.md`，前后未保存编辑、标签、选区、文件树与磁盘相同。
      此证据来自隔离验收副本的直接观测，不替代场景跑批结果。
      → 后端不变量与隔离原生前后对照均已核实，按本批 B 接受直接观测；未逐帧采样。

## 5. 可见面与文案

- [x] 5.1 `cron-state.json` 的 `runs` 记录增加目标 vault 的显示名（注册表 `name`，vault 目录名）；MUST NOT 记绝对路径；
      不作归属 / 派发判据。**机器**：单测。
- [x] 5.2 面板任务行与运行记录在目标 vault ≠ 当前 vault 时以次要文字显示显示名；当前 vault 的任务不显示。
      **机器**：前端单测 + 视觉场景结构断言；**人工**：基线 `--update` 前截图交 Alex 过目（原型未覆盖）。
- [x] 5.3 文案表新增条目（中 / 英）：未登记 vault 的那一句人话、失败可见面里跨 vault 的措辞。**机器**：文案键存在性。
- [x] 5.4 未登记 vault 的面板提示上屏。**真机**。
      → 实际上屏已直接观察（主仓 `.local/acceptance/2026-12-24/panel-registered-and-missing.txt`），仅覆盖上屏观察，不作套件跑批结论。
      → 2026-12-24 已在隔离副本展开全部任务，核对未登记提示与未运行状态。

## 6. 验收场景（新增 + 回扫）

- [x] 6.1 新增验收场景：跨 vault `silent-run` 一条、跨 vault `run-then-notify` 一条，均含「用户正在 A 里编辑未保存内容」
      的情形；另有未登记 vault 跳过 + 面板提示一条。场景文件随实现同 PR。**真机**。
      → 三场景分别在独立配置中直接验证；按本批 B 接受，不声明套件跑批通过。
- [x] 6.2 回扫既有 cron 验收场景的闸期望（派发闸语义已变）：169 / 170 / 171 / 172 / 173 / 174 / 175 / 207–213 / 252 / 270
      逐条核对是否还断言「目标 vault 未打开即延后 / `not_ready` / `vault_not_current`」，过期期望一律改准。
      **机器**（场景静态校验）+ **真机**（复跑）。
      → 静态回扫、旧功能自动回归与原生分项完成。按 B 豁免未执行的人工批准、系统点击与切前台组合；没有将它们记为通过。
- [x] 6.3 新断言的反向必红实测：逐条构造必须让它 FAIL 的输入并实测判红，恢复后再判绿；两次读数进证据。**机器** / **真机**。
      → 后台装配、跨库文件访问、前台状态保护与文件断言已有反向实测。主仓 `.local/missions/cron-rejoin-dec24/`
      下 `cron-xproof-dec24/`、`cron-xassert-dec24/` 与 `cross-front-integrator.log`。不含原生界面与编辑器反例。
      → 已有机器反向与并发对照；按 B 豁免原生编辑器和界面逐项变异，不将其记为通过。

## 7. AI 入口

- [x] 7.1 「定时任务」固定段（`src-tauri/src/harness/prompts/cron-reference.md`）与 `cron_task_create` 工具说明补一句：
      任务的目标 vault 从未在 Lumir 里打开过时任务不会运行，让用户先打开一次。**机器**：装配清单 / 文案自测。
- [x] 7.2 确认 `cron_task_*` 四件工具的参数与校验口径不变（不新增工具、不改参数）。**机器**：既有工具单测不回归。
- [x] 7.3 `lumir` skill：归档时由 `scripts/openspec-archive.mjs` 重新生成并 `--check`；实现期若直接改了 living spec 需同步重新
      生成。**机器**：`node scripts/gen-lumir-skill.mjs --check`。

## 8. 门禁与收尾

- [x] 8.1 `npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` PASS。**机器**。
- [x] 8.2 `bash scripts/docs-check.sh` PASS。**机器**。
- [x] 8.3 `scripts/gate.sh all` 全绿（照抄 `GATE RESULT` 原文行 + 退出码）。**机器**。
      → 本项按既有内存红灯例外结案，非全绿。`GATE RESULT: 26/27 PASS（SKIP 0，沿用 0）`，退出码 1；仅常驻内存 258.67 MB 超过 250 MB。
- [x] 8.4 冷启动读数对照 <300ms 未退化（可派发性检查只在交接前做，不进启动路径）。**机器**。
      → 中位数 133.21 ms，满足 300 ms 绝对合同；历史滚动基线缺失，未作相对退化结论。
- [x] 8.5 探针：两个独立 Runtime 同持一个 vault 时 `vault_patch` 的 revision CAS 与会话级读账本是否等价；provider 闸在
      多个后台运行并发时的排队；超大 vault 上后台运行首次全量枚举耗时。三项结论写进实现期记录。**机器** / **人工**。
      → 2026-12-23 实测完成（另加 design §6 第四项：注册表只读查找与两个写者并发）。完整结论与读数写在 `design.md`
      §6「实现期探针结论（2026-12-23 实测）」；探针代码与原始读数在 git 外
      `/Users/boxcounter/Code/Boxcounter/lumir/.local/probes/cross-vault-dec23/`（`src/`、`out/`、`run-p3.sh`、`run-p4.sh`）。
      四条摘要：
      ① **有条件成立**——顺序交错成立（跨会话写入靠磁盘 revision 检出，`document_conflict`）；并发同窗不成立（两会话
      同一基准同时起跑 1000 轮里 89 轮双成功、后写者静默覆盖先写者；8 写者 200 轮 442 次写入被静默覆盖）；另有新发现：
      账本键只去前导 `./`，`notes//a.md` / `notes/./a.md` / `Notes/A.md` 三种写法绕过本会话账本，allow 档丢冲突信号。
      ② **成立**——子请求 FIFO、父请求可越过排队者、测试的全部配置下未观察到饿死；但排队无超时无取消，且排队时间不计入
      300s 请求超时；标题 / 审查 / 命名三类辅助调用不过闸。
      ③ **成立**——2 万文件 `vault_list` ≈ 81ms、`vault_search` 未命中 ≈ 690ms；5 万文件 ≈ 204ms / ≈ 1.8s；峰值 RSS ≤ 25MB；
      `vault_list` 代价与 `path` / `limit` 无关。
      ④ **不成立**——两个写者共用同一 tmp 名（`<id>.json.tmp`），最终路径可被读到不可解析内容（4 写者 1.12% / 8 写者 11.2%
      的读），已登记 vault 会被读成未登记；是否加固（tmp 名唯一化 / 进程内写锁 / 读侧重试）需实现期裁决。
- [x] 8.6 在 `docs/backlog.md` 归档跟踪队列落一条本 change 的记录；在 `proposal.md` 节点 2 块记录归档前五要件读数。
      **机器**（归档队列门禁）。
      → 归档前队列与节点 2 均已登记；归档后移除活跃队列条目。
