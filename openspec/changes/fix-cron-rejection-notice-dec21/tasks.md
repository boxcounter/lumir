# Tasks: fix-cron-rejection-notice-dec21

> 节点 1 待 Alex 评审。依赖 `add-cron-task-visibility-dec20` 先合入 master（本 change 在它之后实现，见 proposal「依赖」）；它合入前不开工。

## 1. 文案与语气

- [x] 1.1 D873 / D874 文案加「定时任务：」前缀（zh / en，en 沿用 "Scheduled task: "）；语气保持 neutral，`cronNoticeTone` 不动（`cron_click_task_deleted` / `cron_click_notice_stale` 仍是「信息性回执」neutral，无 ✕ / 竖条）
- [x] 1.2 新增动作按钮文案「打开定时任务」（中 / 英；取号避开已占用编号，改号时 `rg` 全部调用点，见 REVIEW.md「文案改号」条）；按钮回调打开 cron 面板（复用 `add-cron-task-visibility-dec20` 的指示钮 / 面板打开路径）
- [x] 1.3 收口分档：有有效任务（指示钮在场）→ 带「打开定时任务」动作钮 + 8 秒；无有效任务 → 无动作钮 + sticky + dismissible（常驻可关闭、不自动消失）
- [x] 1.4 反向必红：`lifetimeMs("neutral", true)` = 8000、`lifetimeMs("neutral", false)` = 3500（动作钮在场才有 8 秒）；去掉动作钮 → 断言判红（回落 3500）、恢复 → 判绿；sticky + dismissible 走 `isClosable` 返回 true 且无计时（两次读数进证据）

## 2. 锚点与归属渲染

- [x] 2.1 新增 cron 锚点解析：`.modeline-cron` 在场 → 锚它；不在场（无有效任务）→ 回退锚 modeline 右端（MUST NOT 回落正文区）；`cron:notice` 监听按 `payload.code` 分流：两条点击被拒 code 走 cron 锚点，其余走 `harnessPaneMount()`（投递失败保持原锚点与 error 语气）
- [x] 2.2 新增 cron 提示堆叠定位模式（`.lumir-toast-stack--cron`）：`position: fixed` 挂 `document.body`，`right` / `bottom` 由 main.ts 按锚点 `getBoundingClientRect()` inline 写入（右下对齐锚点右缘与上沿、向上堆叠）；不污染既有 pane 角锚几何（见 design.md §1）
- [x] 2.3 归属图标：cron 图标字形（与 modeline cron 指示钮同款、`aria-hidden`）插到文案之前（共享 `src/cron-icon.ts` 的 `createCronIcon`，`src/shell.ts` 同源）
- [x] 2.4 视觉场景（断言先行）：有有效任务 → 提示锚在 cron 指示钮上方、不压正文，归属图标 + 「定时任务：」前缀 + 「打开定时任务」动作钮在场、无 ✕；无有效任务 → 提示锚在 modeline 右端、带关闭钮、不自动消失；1200 / 700 / 560 宽 modeline 无溢出（`tests/visual/scenes/cron-rejection-notice.spec.ts`，结构 / 几何断言已绿）
- [x] 2.5 视觉基线 `--update` 前截图交 Alex 过目（无原型核对，按 AGENTS.md 基线纪律）。2026-12-22 Alex 过目原型截图后回复「通过。」，两条基线随实现提交入库

## 3. 面板让位

- [x] 3.1 面板打开时提示让位（堆叠容器 `bottom` 提高到面板上沿上方），二者纵向堆叠、互不遮盖；面板关闭时回位。实现：对 `#lumir-cron-popover` 挂 `ResizeObserver`（开合 0↔实际尺寸、内容填充改变高度都触发，回调在尺寸变化之后、`:popover-open` 已稳定，避开 toggle 事件里读伪类的时序坑）重新定位；间隙唯一真源 CSS token `--sp-4`
- [x] 3.2 视觉场景：面板打开 + 提示同时在场的堆叠布局（同 2.4 的 spec）

## 4. 验收

- [x] 4.1 回扫真机场景 `scripts/acceptance/scenarios/252-cron-click-after-exit.md`：判据 6 的 `ax.has` 改为新文案「定时任务：这条提醒对应的任务已删除」，判据 8 的两条 `ax.not` 改为「定时任务：」前缀的新串；其余判据（click 计数 / 不发起运行 / `notice_unknown` 不上屏）不变
- [x] 4.2 真机 `node scripts/acceptance/run.mjs 252` 两条被拒提示 PASS（bundle 档）。2026-12-22 21:43 PASS（33 断言，含两条「有有效任务时提示带『打开定时任务』动作钮」）；证据 `.local/acceptance/2026-12-22/252-cron-click-after-exit`
- [ ] 4.3 `scripts/gate.sh all` 全绿；`npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` PASS。**部分完成**：`scripts/gate.sh quick` 全绿、openspec validate PASS；`all` 档的 visual-regression 因两条新截图基线未 `--update`（待 Alex 过目，见 2.5）判红，其余 PASS
- [ ] 4.4 节点 2 记录按 `proposal.md`「节点 2：归档记录」五态表填写（口径见 `docs/process/openspec-workflow.md`「状态分列」）；失败项按「失败与 finding 归类」四类归因，不混算。**归档时填**

## 5. AI 入口

- [x] 5.1 不涉及：本 change 不改任何调度工具 / 系统上下文 / 模型可达途径，只改两条提示的呈现（前端 toast 层）。豁免理由：无新 capability、无新工具、不触及模型侧；被拒提示由 Rust 侧 `code` 触发、前端呈现，模型无入口；lumir skill 无正文变化，不重新生成。
