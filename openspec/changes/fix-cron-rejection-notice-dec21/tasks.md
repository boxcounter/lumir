# Tasks: fix-cron-rejection-notice-dec21

> 节点 1 待 Alex 评审。依赖 `add-cron-task-visibility-dec20` 先合入 master（本 change 在它之后实现，见 proposal「依赖」）；它合入前不开工。

## 1. 文案与语气

- [ ] 1.1 D873 / D874 文案加「定时任务：」前缀（zh / en，en 沿用 "Scheduled task: "）；`src/copy.ts` 的 `cronNoticeTone` 把 `cron_click_task_deleted` / `cron_click_notice_stale` 归 error（注释同步改准）
- [ ] 1.2 单测：`cronNoticeTone` 对两条点击被拒 code 返回 error、对 `cron_notify_delivery_failed*` 仍返回 error、对未登记 code / 只有 message 仍返回 neutral
- [ ] 1.3 反向必红：把一条被拒 code 从 error 集合挪走 → 断言判红；恢复 → 判绿（两次读数进证据）

## 2. 锚点与归属渲染

- [ ] 2.1 新增 cron 指示钮锚点解析（`.modeline-cron`，不存在时回落到既有 `harnessPaneMount()`）；`cron:notice` 监听按 `payload.code` 分流：两条点击被拒 code 走 cron 锚点，其余走 `harnessPaneMount()`
- [ ] 2.2 新增 cron 提示堆叠定位模式（`.lumir-toast-stack--cron`，`bottom: 100%` 相对 cron 指示钮、向上堆叠、右对齐钮右缘）；不污染既有 pane 角锚几何
- [ ] 2.3 归属图标：cron 图标字形（与 modeline cron 指示钮同款、`aria-hidden`）插到 ✕ 字形之前
- [ ] 2.4 视觉场景（断言先行）：提示锚在 cron 指示钮上方、不压正文；归属图标 + 「定时任务：」前缀 + error ✕ / 关闭钮同时在场；1200 / 700 / 560 宽 modeline 无溢出
- [ ] 2.5 视觉基线 `--update` 前截图交 Alex 过目（无原型核对，按 AGENTS.md 基线纪律）

## 3. 面板让位

- [ ] 3.1 面板打开时提示让位（堆叠容器 `bottom` 提高，提示上移到面板上方），二者纵向堆叠、互不遮盖；面板关闭时回位
- [ ] 3.2 视觉场景：面板打开 + 提示同时在场的堆叠布局

## 4. 验收

- [ ] 4.1 回扫真机场景 `scripts/acceptance/scenarios/252-cron-click-after-exit.md`：判据 6 的 `ax.has` 改为新文案「定时任务：这条提醒对应的任务已删除」，判据 8 的两条 `ax.not` 改为「定时任务：」前缀的新串；其余判据（click 计数 / 不发起运行 / `notice_unknown` 不上屏）不变
- [ ] 4.2 真机 `node scripts/acceptance/run.mjs 252` 两条被拒提示 PASS（bundle 档）
- [ ] 4.3 `scripts/gate.sh all` 全绿；`npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` PASS
- [ ] 4.4 节点 2 记录按 `proposal.md`「节点 2：归档记录」五态表填写（口径见 `docs/process/openspec-workflow.md`「状态分列」）；失败项按「失败与 finding 归类」四类归因，不混算

## 5. AI 入口

- [ ] 5.1 不涉及：本 change 不改任何调度工具 / 系统上下文 / 模型可达途径，只改两条提示的呈现（前端 toast 层）。豁免理由：无新 capability、无新工具、不触及模型侧；被拒提示由 Rust 侧 `code` 触发、前端呈现，模型无入口；lumir skill 无正文变化，不重新生成。
