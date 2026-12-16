# Tasks: harness-plan-progress-dec16

## 1. 后端
- [x] 1.1 `update_plan` 工具定义、校验、派发（tools.rs），权限登记
- [x] 1.2 `plan` 事件、会话快照字段、持久化与恢复；ts-rs 重导出 `src/bindings/**`
- [x] 1.3 Rust 单测：合法 / 两项 in_progress / 超限 / 空列表清空 / 快照恢复

## 2. 前端
- [x] 2.1 进展条（折叠 / 展开 / 待批变色自动展开 / 无计划退回相位计数）
- [x] 2.2 子任务行（图标 + 一句话 + 读数；详情最近 3 至 5 步、denied_calls、模型与用量殿后）
- [x] 2.3 对话流 `task` 行去停止、改只读指针；窄宽布局修复
- [x] 2.4 删除旧任务控制区，回扫引用旧控制区的单测与视觉断言

## 3. AI 入口
- [x] 3.1 `update_plan` 即模型入口；更新 `scripts/gen-lumir-skill.mjs` 正文与系统提示词，重新生成并 `--check`

## 4. 验证
- [x] 4.1 `npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` 通过
- [x] 4.2 `cargo test`（src-tauri）、`scripts/gate.sh quick`、`scripts/gate.sh visual` 全绿 —— lead 2026-12-17 于 tip `5357b738`：`GATE RESULT: 19/19 PASS（SKIP 0，沿用 0）` 退出码 0（visual 档含 quick 全项与 cargo-test）
- [x] 4.3 新增 / 修改的断言逐条做反向必红实测，两次读数记进证据（读数见 `.local/missions/harness-plan-progress-dec16/mutations.md`：progressVisible 取反 → 红；shouldAutoExpand 每次渲染展开 → 红；Rust 两项 in_progress 判据放宽 → 红；均已还原转绿）
- [x] 4.4 新增验收场景（scripts/acceptance/scenarios）并重生成 COVERAGE.md
- [x] 4.5 截图（新旧）放 `.local/reviews/harness-plan-progress-dec16/`，基线 `--update` 等 Alex 裁决 —— 截图已出（screens/）；偏离口径后无基线变化，无需 `--update`
- [x] 4.6 节点 2 记录按 proposal 五态表填写（implemented / released / machine PASS / native PASS / archived）—— 见 proposal「节点 2：归档记录」
