# Tasks: widen-harness-reading-column-dec17

## 0. 节点 1

- [x] 0.1 Alex 通过提案（2026-12-17 原话「proposal 通过，请你安排。」）；裁决点 1、2 按提案推荐执行（composer 对齐；默认 720 → 760）

## 1. 配置与 token

- [x] 1.1 Rust `ui.harness_content_width: Option<f64>`：默认 None、validate 越界回落 None + warning、类型不符整文件回落单测
- [x] 1.2 `config_set_ui_value` 支持写 `null`（若当前不支持），单测覆盖「写 null 后其余字段逐键保留」
- [x] 1.3 ts-rs 重导出 `src/bindings/**` 并 `git add`
- [x] 1.4 `src/content-width.ts`：`--layout-harness-measure` 唯一写入点；跟随态随编辑器施加同步；删除 `--layout-review-measure`

## 2. 布局

- [x] 2.1 `src/harness-panel.css`：阅读栏居中、消息内块不伸出、用户消息贴右缘与 who 行右对齐
- [x] 2.2 composer 输入区与阅读栏同宽同位（按裁决点 1 结果；不通过则删此项与对应 delta）
- [x] 2.3 复制钮、消息摘录浮钮、引用浮钮定位在新几何下复核

## 3. 入口

- [x] 3.1 modeline 栏宽浮层：复选框「Agent 单独设置」+ 条件 range + 读数；不新增 modeline 按钮
- [x] 3.2 设置「阅读」节同结构；不进 Draft / 脏判定 / `settings_apply`
- [x] 3.3 `src/copy.ts` 三语文案

## 4. 测试与验收

- [x] 4.1 单测：跟随 / 单独 / 越界 / 取消勾选写 null；两入口同步
- [x] 4.2 视觉场景：回改依赖 720 与左对齐的既有断言（harness-typography-nov23、m347、m351、m628、m703 等，逐个 grep 核对）；
      新增居中 / 不伸出 / 用户右缘 / composer 对齐的结构断言（三宽度 × 三主题）
- [x] 4.3 整页基线重截：截图先送 Alex 过目再 `--update`（人肉裁决点）——Alex 2026-12-17 批准，6 个 spec `--update-all` 104 passed，提交 1ede8099
- [x] 4.4 新增 / 更新验收场景：真机 WKWebView 下解绑、调宽、重启持久化、恢复跟随（场景 `946-harness-content-width-dec17`）
- [x] 4.5 AI 入口：重新生成 `lumir` skill 正文（`scripts/gen-lumir-skill.mjs`），写明 `ui.harness_content_width` 的跟随语义
- [ ] 4.6 `scripts/gate.sh all` 全绿——未全绿：`GATE RESULT: 25/26 PASS（SKIP 0，沿用 0）` 退出码 1，唯一 FAIL `perf-thresholds`（resident-memory max 267.44MB > 250MB）。同机 A/B：本 change 前的 3e7da710 实测 267.6 / 275.3MB，本 change 267.2–268.3MB，归类「环境 INVALID / 既有问题」，非本 change 引入；待 Alex 裁决阈值处理

## 5. 验证

- [x] 5.1 `npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` 通过
- [x] 5.2 新增 / 修改的断言逐条做**反向必红**实测：构造必须让它 FAIL 的输入，实测判红；恢复后判绿。两次读数记进证据（视觉 M1–M10 mutant 日志与场景 946 reverse-fail，见 `.local/reviews/widen-harness-reading-column-dec17/`、`.local/acceptance/2026-12-17/`）
- [ ] 5.3 节点 2 记录按 `proposal.md` 五态表填写；失败项按「失败与 finding 归类」四类归因
