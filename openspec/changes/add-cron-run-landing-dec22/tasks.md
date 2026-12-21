# Tasks: add-cron-run-landing-dec22

> 节点 1 待 Alex 裁决（proposal 的「已定方案（代裁）」D1–D5 与「起草期发现的事实冲突与待裁决点」）。
> 面板「立即运行」那条路径依赖在途 change `add-cron-task-visibility-dec20` 先落地；只做「点击到点通知
> 发起的那次运行」不依赖它。

## 1. 回报通道（Rust）

- [ ] 1.1 `cron.rs` 增 `LandingReport`（`path` / `heading?` / `line?` / `revision`）与 `LandingPort` 契约
      （形态照 `CronPort`：契约在 `cron.rs`，实现落 `lib.rs`，单测用替身）
- [ ] 1.2 校验实现：`path` 形状 → `fs_io::resolve_in_vault_for_agent`（vault 边界 + deny 闸）→
      `fs_io::file_revision`（可读文件 + 产出 revision）→ `heading` / `line` 形状；每一步失败整笔丢弃并回执
      结构化错误（`landing_path_invalid` / `landing_path_escape` / `landing_target_unreadable`）
- [ ] 1.3 进程内接收端：按 `run_id` 存最后一次回报（覆盖），终态时取走；MUST NOT 落盘
- [ ] 1.4 注入：只在用户在场发起的运行里注入接收端（点击发起；面板「立即运行」按在途 change 的
      `Trigger::Manual` 形态接）；无人值守运行不注入
- [ ] 1.5 单测：四类失败各一条；`revision` 与 `fs_io::file_revision` 逐字相同；多次回报以最后一次为准；
      无人值守运行无接收端

## 2. 工具与 AI 入口

- [ ] 2.1 新增工具定义（参数只有 `path` / `heading` / `line`，**不接受** `revision`）与执行实现；
      `ToolContext` 增 `landing: Option<&dyn LandingPort>`，`None` 时回执 `tool_unknown`
- [ ] 2.2 注册面：定义在白名单闸之后按「本次运行有接收端」追加；`RunSpec.tool_policy.allow` 保持 9 件
      vault 工具不变；可见面与可执行面共用同一个判据
- [ ] 2.3 工具描述写明何时调用（运行做完了、结果在某个文件的某个位置时）与三档降级的含义；
      **不改**「定时任务」固定段正文（该 requirement 已被在途 change MODIFIED）
- [ ] 2.4 **AI 入口**：重新生成 `lumir` skill（`scripts/gen-lumir-skill.mjs`）并 `--check`；`src/bindings/**`
      的 ts-rs 重导出随实现提交
- [ ] 2.5 回扫既有断言：cron 交接白名单为 9 件的测试（`src-tauri/src/cron.rs` 与
      `src-tauri/src/harness/run.rs` 的相关用例）与既有验收场景里对「无人值守运行看不见某工具」的期望，
      逐条确认本 change 不改变它们；确需改的逐条改准并写明理由

## 3. 终态提示事件

- [ ] 3.1 守护线程 `finish()` 处取走该 `run_id` 的回报；触发源是用户在场发起且回报在场时发
      `cron:landing` 事件（载荷 `{run_id, vault, path, heading?, line?, revision}`）；否则不发
- [ ] 3.2 单测：终态发事件的四种组合（有 / 无回报 × 用户在场 / 无人值守）；不写 `cron-state.json`；
      不改结果通知的投递与点击处置

## 4. 前端：提示与落地

- [ ] 4.1 订阅 `cron:landing`；提示文案取文案表（中 / 英）、动作「打开并定位」；锚点沿用
      `harnessPaneMount()`、时长沿用 `toast-stack.ts` 的 `LIFETIME_MS`；运行结束不自动打开、不移动光标、
      不抢焦点
- [ ] 4.2 落地：把三档降级判定抽成纯函数（revision 比对 + 有无 line / heading → 定位 / 只打开 / 提示），
      单测直接跑行为；`ensureCronVault` → `fsReadSnapshot` 取当前 revision → dirty 判据 → 判定 →
      `openPathAtLine(jumpPlanFor(...), path, line)`
- [ ] 4.3 标题重算复用 `toc.ts` 的 `extractHeadings`：唯一匹配才落点；零匹配 / 多匹配各给一句人话，
      MUST NOT 猜第一个；MUST NOT 新写第三份标题解析
- [ ] 4.4 `line` 越界显式判界并提示，MUST NOT 静默钳到末行；落地 MUST NOT 传 `lineEnd`（不产生瞬态
      行高亮）；焦点走 `jumpToLine`，`jumpPlanFor` 加焦点开关而不是新写第二个装配点
- [ ] 4.5 单测：三档降级各一条、逃逸与不可读的收口、revision 变化、dirty 目标、标题零 / 多匹配

## 5. 诊断与信息卫生

- [ ] 5.1 诊断事件 `cron_landing_reported` / `cron_landing_rejected`：只记任务 id、run id、错误码、
      是否带 heading / line 的布尔；MUST NOT 记绝对路径、相对路径、文件内容、heading 文本
- [ ] 5.2 提交前对改动面做一次 text 级 grep 清扫：落地目标、绝对路径、真实 vault 内容都不得入库；
      fixture 一律合成

## 6. 验收

- [ ] 6.1 新增或更新验收场景（随实现同 PR）：点击到点通知 → 运行 → 提示 → 点动作 → 目标文件打开且
      光标在当天标题下；文件不存在 / 目标会话 dirty / vault 切换被拒各一条收口
- [ ] 6.2 视觉场景（断言先行）：提示与动作在场、不压正文、不抢焦点；落地后目标行进入视口；
      基线 `--update` 前截图交 Alex 过目（无原型核对的视觉变化）
- [ ] 6.3 零字节改动断言：落地前后目标文档内容与 revision 逐字节不变、撤销栈不变
- [ ] 6.4 新增 / 修改的断言逐条做**反向必红**实测：构造必须让它 FAIL 的输入（把 revision 改成不一致、
      把标题挪走、把目标行移出视口、断开事件通道），实测判红；恢复输入后判绿。两次读数记进证据
- [ ] 6.5 `npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` 通过；`scripts/gate.sh all` 全绿；
      `node scripts/acceptance/run.mjs` 新场景 PASS；冷启动读数对照 <300ms 未退化
- [ ] 6.6 在 `proposal.md` 节点 2 块记录归档前五要件读数（口径见
      [docs/process/openspec-workflow.md](../../../docs/process/openspec-workflow.md)「状态分列」）
