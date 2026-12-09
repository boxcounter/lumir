# Tasks: rename-generic-preset-label-dec09

## 1. 文案与消费面

- [x] 1.1 `src/copy-data.ts` + `文案-Copy.md`：D725 完整标签改为「兼容端点（OpenAI / Anthropic）」/「Compatible endpoint (OpenAI / Anthropic)」
- [x] 1.2 新增 D1155 短标签「兼容端点」/「Compatible」（接 deck 末位 D1154；同步更新「当前末位」与分配记录）；`src/settings-panel.ts` 加 `presetListLabel()`，**列表行可见标签**用它，添加表单 / 编辑表单头 / 只读预设字段与列表行 `aria-label` 仍用完整标签 `presetLabel()`
- [x] 1.3 `src/copy-data.ts` + `文案-Copy.md`：引用旧标签的三条（D696 / D907 / D937）改写为「兼容端点预设」/「compatible-endpoint」，其余信息逐字保留；D907 / D937 的「位置」列同步
- [x] 1.4 `src-tauri/src/config.rs` / `src-tauri/src/harness/llm.rs`：4 条诊断 message 的旧标签措辞同步（message 不上屏，按 `ui-language` 规格只作日志 / 兜底）
- [x] 1.5 `scripts/acceptance/scenarios/264-first-run-provider-config.md`：点击目标与「列表出现预设名」断言改用新 English 完整标签
- [x] 1.6 `scripts/acceptance/scenarios/250-settings-panel-provider-crud.md`：预设组描述把「三档」改准为四档

## 2. 规格增量

- [x] 2.1 `openspec/changes/rename-generic-preset-label-dec09/specs/harness/spec.md`：MODIFIED「provider 条目与预设」整块复制现行 living spec，改两处——「本地 OpenAI 兼容端点」改「本地兼容端点（OpenAI / Anthropic）」、`base_url` 空串回落的预设枚举补 `anthropic`
- [x] 2.2 `npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` 通过
- [x] 2.3 `design.md` D1 记录 Alex 2026-12-09 对列表行短标签的裁决原话「1」与五个展示面的取值表

## 3. 断言与验证

- [x] 3.1 `tests/unit/copy.test.ts`：钉 D725 完整标签 / D1155 短标签各自的值，并断言 D696 / D907 / D937 不再含已退役措辞
- [x] 3.2 `tests/visual/scenes/m734-settings-panel.spec.ts`：最窄视口（900×700）下 `local-lab` 行 id `scrollWidth <= clientWidth`、列表可见标签是 `· 兼容端点`、`aria-label` 是完整标签；添加表单 generic 预设名是完整标签
- [x] 3.3 新增 / 修改的断言逐条做**反向必红**实测：① 列表行换回完整标签 ⇒ 短标签断言与 id 不截断断言判红；② `aria-label` 换用短标签 ⇒ aria 断言判红；③ 添加表单换用短标签 ⇒ 完整标签断言判红；④ copy 单测把 D725 改回旧值 / D1155 改值 ⇒ 判红。恢复后逐条判绿，两次读数记进证据
- [x] 3.4 `node tests/unit/run.mjs` 全绿（含 deck ↔ 文案表漂移门禁、`tests/unit/first-run-error-copy.test.ts`）+ `node scripts/acceptance/run.mjs --check` 通过
- [x] 3.5 `scripts/gate.sh quick` 通过（GATE RESULT 原文行 + 退出码进 proposal 节点 2 记录）
- [x] 3.6 `scripts/gate.sh visual`（`LUMIR_VISUAL_PORT=4530`）：`GATE RESULT: 15/15 PASS（SKIP 0）` exit 0（全量模式含像素对比、1643s），但属**容差内通过**——m734 的 9 张元素基线仍是旧标签画面（评审 r1 P1-1 阈值 0 实测 483–1881 像素差）；未 `--update`；决策对照与完整日志落 `.local/reviews/rename-generic-preset-label-dec09/`（README 列清单）
- [x] 3.7 Alex 2026-12-09 过目后原话「更新」：已刷新 9 张 m734 基线（01-configured / 02-narrow×2 / 03-eink / 05-add-duplicate / 06-delete-confirm / 07-naming-closed / 08-image-no-vision / 10-saving），`git status` 恰为这 9 张 PNG，04-empty / 09-validation-error 未变；`playwright test --update-snapshots=all scenes/m734-settings-panel.spec.ts --project=chromium` 45 passed（`run.sh --update` 的 `changed` 模式不会重写容差内通过的快照，实测 0 变化，故用 `all` 强制刷这 9 张）；刷新后 `scripts/gate.sh visual`：`GATE RESULT: 15/15 PASS（SKIP 0）` exit 0（全量模式，2231 ✓ / 0 ✘ / 0 pixel-skip，1662s）

## 4. 节点 2 与归档跟踪

- [x] 4.1 节点 2 记录按 `proposal.md` 的「节点 2：归档记录」五态表填写（implemented / released / machine PASS / native PASS / archived）；失败项按「失败与 finding 归类」四类归因
- [x] 4.2 `docs/backlog.md` 归档跟踪队列落一条记录（tasks 全勾后；判据见 openspec-workflow「归档队列的机器判据」）。本 change 无对应的 backlog 待修条目需要同批删除（起草时已 `rg` 核对）

## 5. 评审 r1 返修（changes-requested @b1ba34d9）

- [x] 5.1 proposal / tasks / backlog 口径改准：9 张 m734 基线已过期（旧标签画面，容差内通过）；删掉 proposal 的「不更新视觉基线」Non-goal，新增基线过目与更新任务（3.7）
- [x] 5.2 settings MODIFIED 增量整块复制「provider 的增删改与稳定 id」：列表行短标签 D1155 / 行 aria-label 与添加·编辑·只读面完整标签 D725 + 一条 Scenario；`validate --strict` + `openspec-archive-check --change` PASS
- [x] 5.3 m734 新测试补编辑表单头 `.lumir-set-provider-sub` 与只读预设字段的完整标签断言，逐条反向必红
- [x] 5.4 场景 264 预设组描述改「四档」；列表行断言锚定行的读屏名（id + 完整标签 + 状态），不再用会被编辑表单头满足的裸子串
- [x] 5.5 proposal 记录 D937 英文列 provider→preset 的措辞修正；删除 m734 spec 文件末尾多余空行
- [x] 5.6 `scripts/gate.sh quick`：`GATE RESULT: 13/13 PASS（SKIP 0）` exit 0；视觉子集（chromium）：m734-settings-panel + first-run-onboarding-nov25 + first-run-empty-state + first-run-error-copy，72 passed exit 0（含像素对比）