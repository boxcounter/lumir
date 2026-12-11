# Tasks: propose-provider-base-url-visible-dec11

## 1. 前端：Base URL 字段从高级区移到基础区

- [x] 1.1 `src/settings-panel.ts` 把 `renderAdvanced` 里的 Base URL 字段块（`src/settings-panel.ts:2656-2735`：label / state / 恢复默认 / 输入框 / 目的地警示 / 错误）搬进 `renderProviderForm` 的基础区，顺序为 API Key → 模型清单 → Base URL（`src/settings-panel.ts:2362-2366`）；`renderAdvanced` 只保留预设（只读）与 Wire 方言，仍默认折叠
- [x] 1.2 保持 Base URL 的草稿态与保存 patch 形状不变（`baseUrlEdit` / `base_url` 的 FieldEdit 逻辑不动），只改 DOM 挂载位置；`isCustomBase`、`baseResetVisible`、警示显隐等既有逻辑原样跟随
- [x] 1.3 `src/copy-data.ts` D754 文案改为「高级 · 预设 / Wire 方言」/「Advanced · preset / wire API」；同步更新 `文案-Copy.md` D754（zh/en 受 copy.test 漂移门禁约束）与 40 条「基础区 / 高级区」结构描述（保持文档准确，非门禁要求）
- [x] 1.4 视觉核对：基础区多一个字段后表单不溢出、高级区折叠钮文案更新；`src/settings-panel.css` 无需调整

## 2. 视觉与验收场景更新

- [x] 2.1 `tests/visual/scenes/m734-settings-panel.spec.ts`：`line 1130-1131` 的 Base URL 恢复默认断言不再先点 `.lumir-set-adv-toggle`，改为直接定位 `#lumir-set-base-url`；`line 499`（wire 仍在高级区）与 `line 526-527`（预设只读仍在高级区）复核后保持不变；另修 1613 的 fixture（`base_url.value` 从对象值改回纯字符串）——移动后该字段无条件渲染，暴露了这处被折叠区藏住的畸形 fixture
- [x] 2.2 `scripts/acceptance/scenarios/264-first-run-provider-config.md`：删除「展开高级区」这一步（`scenario:116-123`），Base URL 直接填；同步废弃该步 target 名
- [x] 2.3 视觉像素基线 `tests/visual/baselines/m734-settings-panel.spec.ts-snapshots/` 重截完成：Alex 2026-12-11 22:00「截图我没有异议，可以更新视觉基线。」（人肉裁决点，截图先过目在 `.local/reviews/dogfood-dec11/base-url/`）后 `--update` 7 张（01-configured / 02-narrow-1280x800 / 03-eink / 07-naming-closed / 08-image-no-vision / 09-validation-error / 10-saving），commit `619702f1`

## 3. 验证

- [x] 3.1 `npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` 通过（Totals: 35 passed, 0 failed）
- [x] 3.2 `pnpm test`（前端单测 2485 pass / 0 fail）与 `tests/visual` 的 tsc 通过
- [x] 3.3 本地 `scripts/gate.sh visual` `GATE RESULT: 15/16 PASS（SKIP 0）`（exit 1），唯一红 = editing-oracle IME settle 墙钟 60ms 负载 flake，判环境 INVALID（证据 `.local/probes/ime-oracle-dec11/report.md`；master 已合负载复核 `17ae9d6e`）；`--update` 后 7 张像素层转绿、结构/计算属性断言全绿、1613 修复后转绿
- [x] 3.4 真机验收场景 264 复跑 PASS（36 断言），证据 `.local/acceptance/2026-12-11/264-first-run-provider-config/status.txt` = PASS
- [x] 3.5 无新增断言，只改既有断言定位（m734 1130-1131）与一处 fixture（1613 的 base_url.value 畸形值）。fixture 修复本身构成一次反向必红：修复前的畸形值在移动后稳定判红（baseUrlValue.trim is not a function），修复后转绿
- [x] 3.6 节点 2 记录已按 `proposal.md`「节点 2：归档记录」五态表填写（implemented / released / machine PASS / native PASS / archived；失败项按「失败与 finding 归类」四类归因），见 proposal.md
