# Tasks: refine-list-hanging-indent-dec02

## 1. 规格与合同

- [x] 1.1 `openspec/changes/refine-list-hanging-indent-dec02/specs/editor-live-preview/spec.md`：
      新增「嵌套列表悬挂缩进的内容列递推」requirement（系数 1、单位定义、悬挂对齐、
      文档字节与解析深度不变；三层 scenario 覆盖 1–4 层 / 多位 marker 与任务项 / 主题与字号）
- [x] 1.2 `proposal.md` / `design.md`：记录 Alex 2026-12-02 批准、现状与目标公式、影响面核对表、
      测试矩阵与「哪些像素变化是预期」

## 2. 机器断言（先写、先红）

- [x] 2.1 新增 `tests/unit/list-hanging-indent.test.ts`：递归求组（祖先组显式传入），断言
      `body == (parent ? parent.body + 1 : 0) + width`、`body − width − parent.body == 1`、
      `depth`、组宽公式；覆盖 1–4 层 × ul / ol / task × marker 1 / 9 / 10 / 100 ×
      同级混排（组宽取最大显示 marker）；单项组另断言 `estimateGroup` 与扫描相等；文档逐字节不变
- [x] 2.2 新增 `tests/visual/scenes/lists-hanging-indent.spec.ts`：真实渲染下断言
      `padding-inline-start == --lp-list-body`、顶层 `body == marker`、
      嵌套 `bodyChild == (parentBody / unitParent + 1) × unitChild + markerChild`、
      marker 盒右缘 / 正文首字符 x 与内容列对齐（±1px）、文档字节与渲染层级数不变；
      主题 light / dark / eink 与字号 +1 档各跑一遍；候选截图仅在
      `LUMIR_HANGING_INDENT_CAPTURE` 置位时写盘
- [x] 2.3 先对现状（`+2`）跑 2.1 / 2.2，目标断言判红：单元 7 条 fail / 1 条 pass（唯一 pass 是
      「估算 == 扫描」，两侧同式、本就对系数无区分度）；视觉 3 个主题全 fail，签名
      `8.1123…px > 0.75`（恰多 1 个单位）。读数：
      `.local/probes/list-hanging-indent-dec02/{unit-red-before,visual-red-before}.log`

## 3. 实现

- [x] 3.1 `src/preview/lists.ts` 的 `groupContext()`：嵌套增量 `2 → 1`，并就地写明单位模型
      （父内容列 + 1 个 marker 宽度单位 + 本组 marker 宽；Alex 2026-12-02 裁决）
- [x] 3.2 核对无第二处同语义写值：`body = context.indent + shape.width`、`groupItemShape` 的
      marker 宽度、编号、canvas 测量、`theme.ts` 的标记字号档与 `--lp-list-*` 规则均未改动
      （`git diff` 只有 `groupContext` 一处实现改动）

## 4. 验证

- [x] 4.1 `npx --yes @fission-ai/openspec@1.12.0 validate --all --strict`：`Totals: 42 passed,
      0 failed (42 items)`
- [x] 4.2 相关单测 38/38（新增 8 + `list-group-estimate` / `list-ordered-numbering` /
      `list-lazy-continuation` / `content-restyle`）；`pnpm test` 全量
      `tests 2255 / pass 2255 / fail 0`（`.local/probes/.../unit-full.log`）
- [x] 4.3 目标视觉场景：`scenes/lists-hanging-indent.spec.ts` 3 passed（light/dark/eink）；
      `scenes/lists.spec.ts` + `scenes/render-quote-list.spec.ts` +
      `scenes/restyle-content-types.spec.ts` 27 passed
- [x] 4.4 反向必红：把 `groupContext` 增量临时改回 `2`，单元 6 fail / 2 pass、视觉 3 fail；
      恢复 `1` 后单元 8/8 绿、视觉 3/3 绿。读数：
      `.local/probes/list-hanging-indent-dec02/{unit-red-reverse,visual-red-reverse,
      unit-green-restored,visual-green-restored}.log`
- [x] 4.5 `pnpm exec tsc --noEmit` 退出码 0；`scripts/docs-check.sh` PASS
- [x] 4.6 真机：核过 `scripts/acceptance/scenarios/` 的列表场景（120 lazy continuation、153 输入、
      43 / 888 TAB、269 等）——判据是源码字节与字符列，AX 是源码口径，没有内容列 / 悬挂缩进
      断言；渲染几何的 oracle 在 chromium DOM，本 change 不新增真机场景。本 worktree 无
      `src-tauri/target`，未做全量 cargo 构建
- [x] 4.7 候选 before / after / diff 图落主仓 `.local/reviews/list-hanging-indent-dec02/`
      （git 外；已 `ls`：三主题 before/after/diff 共 9 张 + `README.md`），覆盖 1–4 层与
      `100.` 长 marker、三主题；**视觉基线文件保持不动**（`--update` 归 Alex 人肉裁决点）。
      2026-12-03 Alex 批准三主题候选（范围仅限候选图展示的 +1 效果），既有像素基线未改；
      K3 确认目标 diff 不涉及既有 baselines（`k3-verdict.md`，bound `d6a9e891`）
- [x] 4.8 边界声明与集成读数（归档期回填）：全量 `scripts/gate.sh` 由主会话在两 change 合并后
      执行——集成档 `GATE RESULT: 14/15 PASS（SKIP 0）`，唯一 FAIL `cargo-test` 为
      `harness::withdraw_tests::withdraw_reports_incomplete_rollback_when_cleanup_also_fails`
      偶发（1307 passed / 1 failed），`visual-regression` PASS（1516s）；随后 lib 全量复跑
      `1308 passed / 0 failed`（`.local/missions/list-hanging-indent-dec02/gate-visual-integrated-r2.log`、
      同目录 `cargo-test-lib-retry.log`）。本 change 不新增像素基线变化，未执行 `--update`
- [x] 4.9 节点 2 记录按 `proposal.md` 的「节点 2：归档记录」五态表填写（口径见
      `docs/process/openspec-workflow.md`「状态分列」）
- [x] 4.10 视觉裁决归档（2026-12-03）：Alex 对三主题 before / after / diff 候选
      （`.local/reviews/list-hanging-indent-dec02/`）明确「通过」，批准 +1 的实际效果；
      批准范围仅限候选图展示的变化（深度 ≥2 的列表行横向收紧 1 个单位，其余不动），
      不扩大为允许候选外的任何变化。现有视觉基线未改；K3 确认目标 diff 不涉及既有
      baselines（`k3-verdict.md`，clean / merge，bound `d6a9e891`）

## 证据指针（主仓 `.local/`，不落 worktree）

- 红态 / 绿态日志：`.local/probes/list-hanging-indent-dec02/`
- 候选图：`.local/reviews/list-hanging-indent-dec02/`
