# Tasks: add-hourly-approval-card-schedule-dec23

> 节点 1：Alex 2026-12-23 原话「补上。」（创建小时级任务时批准卡的调度信息不能只显示相位时间）。
> 纯前端呈现修正；后端 `create_preview` 已下发 `every_hours`，本 change 不碰后端、不改调度。

## 1. 前端呈现

- [x] 1.1 `CronTaskPreview` 增 `every_hours`；`parseCronTaskPreview` 解析（整数 1..=23，其余按缺席）
- [x] 1.2 新增共享 `hourlyScheduleText`（`src/cron-schedule.ts`，列表与批准卡同源）：英文单数 D1479 / 复数与
      中文 D1467；`renderCronTaskBlock` 时间行与列表 `frequencyLabel` 都改读它
- [x] 1.3 注册提示按 `every_hours` 分流：小时级 D1476（创建前错过的不会补跑、从下一个计划时间开始）；
      每日 D534/D535、删除 D536 不变
- [x] 1.4 `approvalArgsText` 调度工具分支改读 `cronScheduleLabel`（与卡内频率同源）
- [x] 1.5 小时级创建卡加 `data-cron-hourly` 标记，窄卡按容器宽度自适应：标题可折、键值上下排、按钮整颗换行、
      时间不拆、prompt 软换行无横滚（覆盖 `.lumir-hp-argv` 的 `white-space: pre`）；每日与删除卡不带标记、不动

## 2. 文案

- [x] 2.1 `src/copy-data.ts` + `文案-Copy.md` 新增 D1476（小时级注册提示）与 D1479（小时级英文单数摘要）；
      号段避让在途 `add-cron-cross-vault-run-dec21` 的 D1473–D1475、D1477–D1478

## 3. 视觉断言（断言先行，结构断言 + 像素基线）

- [x] 3.1 新增场景 `tests/visual/scenes/cron-approval-card-schedule-dec23.spec.ts`：小时级调度摘要（英文单数 /
      复数 / 中文）、每日不变、删除不变、指定星期、skip_today=false、语言切换、1200/700/560 宽整卡无溢出（pre /
      dd / 按钮各自 `scrollWidth <= clientWidth`）、长无空格 prompt 自然折行
- [x] 3.2 反向必红实测：临时撤掉 `hourlyScheduleText` 小时级分支与 `data-cron-hourly` 标记，场景转红，恢复后转绿
- [x] 3.3 现状截图落 `.local/reviews/impl-hourly-approval-card-dec23/`（交 lead 自审）
- [ ] 3.4 像素基线 4 张（Alex 2026-12-23 21:12「确认。」批准的小时级三宽中文排版）：`hourly-zh-1200` / `hourly-zh-700`
      整卡、`hourly-zh-560-schedule` / `hourly-zh-560-actions` 分调度区与按钮区；`scripts/visual/run.sh --update`
      仅选本 spec 生成，逐张核对与过目原图同排版，既有基线零变化

## 4. AI 入口

- [x] 4.1 本 change 是纯呈现修正，不新增工具、不改参数、不改「定时任务」固定段；`cron` 能力索引已含
      「every_hours 每 N 小时一次」，无需新增 capability 条目；起草期 living spec 未变，`lumir` skill 无需重新生成，
      归档时由归档包装器重新生成并 `--check`

## 5. 验收

- [ ] 5.1 `pnpm test`（单测 + copy 漂移门禁）全绿（prompt 修复后待复跑）
- [ ] 5.2 `scripts/gate.sh quick` 全绿（prompt 修复后待复跑）
- [ ] 5.3 `scripts/gate.sh visual` 全绿（prompt 修复后待复跑）
- [x] 5.4 `node scripts/acceptance/run.mjs --check` 通过（套件自检；未跑真机）
- [x] 5.5 基线零变化核对：`git status --short -- tests/visual/baselines` 为空
- [ ] 5.6 `npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` 通过（delta 改后待复跑）

## 6. 归档（由编排方执行，本 worker 不勾选、不填记录）

- [ ] 6.1 节点 2 五要件记录（`proposal.md` 节点 2 块）