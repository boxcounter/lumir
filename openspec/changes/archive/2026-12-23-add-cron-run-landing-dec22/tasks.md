# Tasks: add-cron-run-landing-dec22

> 节点 1 待 Alex 裁决（proposal 的「已定方案（代裁）」D1–D5、「对现行条款的改动」与「起草期发现的事实冲突与
> 待裁决点」）。运行记录快照与任务列表行入口依赖 `add-cron-task-visibility-dec20` 先落地——它已于 2026-12-23 归档并入 master；
> 台账条目带落地目标、结果通知点击落地、无人值守回报只依赖已归档的既有链路。

## 1. 回报通道（Rust）

- [x] 1.1 `cron.rs` 增 `LandingReport`（`path` / `heading?` / `line?` / `revision`）与 `LandingPort` 契约
      （形态照 `CronPort`：契约在 `cron.rs`，实现落 `lib.rs`，单测用替身）
- [x] 1.2 校验实现：`path` 形状 → `fs_io::resolve_in_vault_for_agent`（vault 边界 + deny 闸）→
      `fs_io::file_revision`（可读文件 + 产出 revision）→ `heading` / `line` 形状；每一步失败整笔丢弃并回执
      结构化错误（`landing_path_invalid` / `landing_path_escape` / `landing_target_unreadable`）
- [x] 1.3 进程内接收端：按 `run_id` 存最后一次回报（覆盖），终态时取走
- [x] 1.4 注入：**每一次 cron 运行**都注入接收端（定时 / 三个拉取兜底 / 点击发起 / 「立即运行」），
      无人值守运行同样有
- [x] 1.5 单测：各类失败各一条；`revision` 与 `fs_io::file_revision` 逐字相同；多次回报以最后一次为准；
      无人值守运行有接收端

## 2. 工具与 AI 入口

- [x] 2.1 新增工具定义（参数只有 `path` / `heading` / `line`，**不接受** `revision`、绝对路径或 vault 根）
      与执行实现；`ToolContext` 增 `landing: Option<&dyn LandingPort>`，`None` 时回执 `tool_unknown`
- [x] 2.2 白名单：cron 交接的 `tool_policy.allow` 由 9 件改为 10 件（9 件 vault 工具 + 本工具），仍是
      闭集合；交互发送路径与子运行 MUST NOT 拿到它——实现期核对 `TOOL_NAMES` 同时是子运行白名单的界，
      补一条单测断言「子运行的工具清单里没有它」
- [x] 2.3 工具描述写明调用时机（运行做完了、结果在某个文件的某个位置时调用它）与「它不会自己打开文件」；
      **不改**「定时任务」固定段正文（该 requirement 已被已归档 change MODIFIED）
- [x] 2.4 **AI 入口**：重新生成 `lumir` skill（`scripts/gen-lumir-skill.mjs`）并 `--check`；`src/bindings/**`
      的 ts-rs 重导出随实现提交
- [x] 2.5 回扫既有断言：cron 交接白名单件数的测试（`src-tauri/src/cron.rs` 与
      `src-tauri/src/harness/run.rs` 的相关用例）、既有验收场景里对「无人值守运行看不见某工具」的期望、
      「台账写失败后同进程点击照常」一类分支，逐条改准或确认不变

## 3. 终态：两处同源快照与提示事件

- [x] 3.1 运行记录快照：终态时把回报写进该次运行的运行记录，与终态同一次落盘；只落 vault 相对路径
- [x] 3.2 点击快照：`ClickContext` 增可选落地目标；结果 / 失败通知的投递点把同一份目标写进进程内上下文表
      与台账条目（与当时的完整状态同一次原子替换）；到点通知不带也不回填
- [x] 3.3 提示事件：触发源是点击发起或「立即运行」时发 `cron:landing`（`mode: prompt`）；无人值守不发
      提示事件
- [x] 3.4 单测：两处快照逐字相同（存的是回报值本身；绝对路径防线在 `validate_landing` 的逃逸用例）；无回报时
      两处都不带落地目标字段；裁剪 / 挤出整条进行。到点通知条目不被回填与两处同源派生未覆盖：生产今天没有
      回填路径，同源派生由真机场景 1322 守（本批未跑）

## 4. 点击路径与前端落地

- [x] 4.1 点击处置：结果 / 失败通知的上下文带落地目标时，恢复会话之外发 `cron:landing`（`mode: immediate`）；
      无落地目标时行为逐字不变；被判拒的点击不落地；落地失败不把已接受的点击变成拒绝
- [x] 4.2 前端订阅 `cron:landing`：`mode: prompt` 时给提示（文案表、动作「打开」（D1471，2026-12-23
      改为「打开」；任务列表行仍是「打开并定位」）、整条不换行、锚点沿用
      `harnessPaneMount()`、时长沿用 `toast-stack.ts` 的 `LIFETIME_MS`），运行结束不自动打开、不移动光标、
      不抢焦点；`mode: immediate` 时不提示直接落地
- [x] 4.3 `landAt`（三个入口共用）：把三档降级判定抽成纯函数并单测；`ensureCronVault` →
      `fsReadSnapshot` 取当前 revision → dirty 判据 → 判定 → `openPathAtLine(jumpPlanFor(...), path, line)`
- [x] 4.4 标题重算复用 `toc.ts` 的 `extractHeadings`：唯一匹配才落点；零匹配 / 多匹配各给一句人话，
      MUST NOT 猜第一个；MUST NOT 新写第三份标题解析
- [x] 4.5 `line` 越界显式判界并提示，MUST NOT 静默钳到末行；落地 MUST NOT 传 `lineEnd`（不产生瞬态
      行高亮）；焦点走 `jumpToLine`，`jumpPlanFor` 加焦点开关而不是新写第二个装配点
- [x] 4.6 任务列表行：带落地目标的运行记录主动作改为「打开并定位」，「打开会话」收进「…」菜单；
      无落地目标的行维持「打开」= 恢复会话；数据来自后端读出的运行记录，前端不另存
- [x] 4.7 单测：三档降级各一条、逃逸与不可读的收口、revision 变化、dirty 目标、标题零 / 多匹配、
      `mode` 两种取值各一条（判定层；`landAt` 的动作——dirty 时只打开不定位、prompt 时给提示不落地——未覆盖）

## 5. 诊断与信息卫生

- [x] 5.1 诊断事件 `cron_landing_reported` / `cron_landing_rejected`：只记任务 id、run id、错误码、
      是否带 heading / line 的布尔；MUST NOT 记绝对路径、相对路径、文件内容、heading 文本
- [x] 5.2 状态文件只落 vault 相对路径：提交前对改动面做一次 text 级 grep 清扫——`cron-state.json` 的
      写入面与诊断面里不得出现绝对路径；入库制品（fixture、测试数据）不得含真实 vault 内容，一律合成

## 6. 验收

- [x] 6.1 新增或更新验收场景（随实现同 PR）：点击到点通知 → 运行 → 提示 → 点动作 → 目标文件打开且
      光标在当天标题下；点击结果通知 → 会话恢复且落地；跨进程点击结果通知落地；`silent-run` 经任务列表行
      落地；文件不存在 / 目标会话 dirty / vault 切换被拒各一条收口。已加场景 1322（回报→诊断→终态两处
      快照）、1324（进程内点击结果通知落地）、1325（提示动作落地）。2026-12-23 真机：1322 / 1324 / 1325 全 PASS
      （模拟点击探针，无人工点击）。未覆盖：跨进程（应用退出后）点击结果通知落地——待 252 迁移到探针时补；
      `silent-run` 经任务列表行落地与三条失败收口由视觉 / 单测覆盖，无真机场景
- [ ] 6.2 视觉场景（断言先行）：终态提示与动作在场、不压正文、不抢焦点；任务列表行主动作分叉；落地后
      目标行进入视口；基线 `--update` 前截图交 Alex 过目（无原型核对的视觉变化）。已做：任务列表行主动作
      分叉、终态提示在场且三种宽度整条不换行、immediate 打开目标文件、两种失败各给一句人话（cron-landing.spec.ts）；
      未做：提示不压正文 / 不抢焦点、落地后目标行进入视口（真机 1324 / 1325 只判光标所在行，不判视口）
- [x] 6.3 零字节改动断言：落地前后目标文档内容与 revision 逐字节不变、撤销栈不变。revealLineAt 的事务构造
      抽成可导入的纯函数 revealLineSpec（src/landing-reveal.ts，叶子模块），tests/unit/cron-landing.test.ts 直接
      import 断言 docChanged=false + 撤销栈不变 + 文档逐字节不变（真 EditorView 需 DOM，本层在真 EditorState 上
      驱动同一份生产事务）
- [ ] 6.4 新增 / 修改的断言逐条做**反向必红**实测：构造必须让它 FAIL 的输入，实测判红；恢复输入后判绿。
      断言区分度已由独立评审的抽样变异判红佐证（原始实现四条、缺陷修复两条），但未逐条做完，正式双读数记录缺失
- [x] 6.5 `npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` 通过；`scripts/gate.sh all`；
      `node scripts/acceptance/run.mjs` 新场景 PASS；冷启动读数对照 <300ms 未退化（2026-12-23：validate 37 passed；
      `gate.sh all` → `GATE RESULT: 25/26 PASS（SKIP 1，沿用 0）`，唯一 FAIL 是既有 resident-memory 超阈
      （271.34MB vs 门禁阈值 250MB），Alex 裁决按既有红灯处理；真机 1322 / 1324 / 1325 PASS；冷启动 median 140.37ms）
- [x] 6.6 在 `proposal.md` 节点 2 块记录归档前五要件读数（口径见
      [docs/process/openspec-workflow.md](../../../../docs/process/openspec-workflow.md)「状态分列」）。节点 2 由
      lead 在评审 clean 后写（评审 P3-1），本 worker 不填（已填）
