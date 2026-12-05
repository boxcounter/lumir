# Tasks: require-list-marker-separator-dec05

## 1. 节点 1 后落实分隔空白门控

- [x] 1.1 将活动无空格空 marker 的原文规则、首个 `[ \t]` 触发、真列表离开恢复与裸候选撤回写入 `docs/specs/lists.md`；保持结构连续性、通用新项规范化、loose 与 B4 不变。（证据：`docs/specs/lists.md` B1 / B3 / B4 / L5 / L6 / L10）
- [x] 1.2 在 `src/preview/lists.ts` 统一呈现、隐藏区间和导航判定：活动无空格空 marker 不隐藏、不创建 widget、不施加悬挂缩进、没有原子步；首个分隔空白恢复既有反馈。（证据：`emptyMarkerWithoutSeparator` / `ListLineRender.emptyMarkerReveal` / `markerLineText`）
- [x] 1.3 校正命令分流：段落后无空格裸行恢复普通文本命令；真空列表结构命令保持不变；不自动补字节。（证据：`bareListMarkerLine` 的 `spaced` 门控；单测 Enter / Backspace / L6 分流）

## 2. 模型与自动化覆盖

- [x] 2.1 更新独立模型与测试矩阵，覆盖 `1.` / `1)` / `2.` / `9)` × 普通字符 / CJK / 空格 / tab / 多空格 × 文档首部 / 空行后 / 段落后 / 已有列表 / 引用 / 嵌套；期望不得从生产输出反抄。（证据：`tests/unit/list-marker-separator-dec05.test.ts` 的独立模型 + 4×5×8 矩阵；`tests/unit/editing-oracle-model.ts` 同步撤回无空格候选）
- [x] 2.2 新增／更新单元与 Chromium 场景，逐键断言文档、选区、原文、marker、悬挂缩进、隐藏区间和稳定终态，并覆盖 Backspace、undo/redo、粘贴、直接装载、caret 往返、指针与 IME 全生命周期。（证据：`tests/unit/list-marker-separator-dec05.test.ts`、`tests/unit/bare-marker-block.test.ts`、`tests/visual/scenes/list-semantics-dec05.spec.ts`）
- [x] 2.3 新增／更新真机验收场景，验证 `1.` + 普通字符、`1.` + 空格 + 普通字符、caret 离开与精确落盘；使用合成 fixture。（证据：新增 `scripts/acceptance/scenarios/895-list-marker-separator-dec05.md` + fixture；更新 894 / 153；未跑真机，不记 native PASS）
- [x] 2.4 回扫旧“提交后回字面文本”等断言，改成从 compositionstart 起无 marker，避免继续把闪现固化为预期。（证据：`tests/visual/scenes/list-semantics-dec05.spec.ts` IME 用例（含 composition 取消）；`tests/visual/scenes/markdown-editing-stability.spec.ts` 嵌套新组首帧改为「`.` 后原文、首个空格出 marker」；894 / 153 回扫）

## 3. 验证与收尾

- [x] 3.1 `npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` 通过。（证据：`Totals: 40 passed, 0 failed`，exit 0；日志 `.local/missions/require-list-marker-separator-dec05/openspec-validate.log`）
- [x] 3.2 `pnpm test`、`scripts/gate.sh quick` 与本地完整 visual 通过；涉及 `src/preview/**` 必须保留像素层证据。（证据：`pnpm test` 2370 pass / 0 fail；`scripts/gate.sh quick` `GATE RESULT: 13/13 PASS（SKIP 0）`；`LUMIR_VISUAL_PORT=1491 scripts/visual/run.sh` 全量 `2121 passed` / 13 skipped、exit 0；日志 `.local/missions/require-list-marker-separator-dec05/`）
- [x] 3.3 新增／修改断言逐条做反向必红：分别破坏活动无空格 reveal、首个分隔空白触发、真列表离开恢复与命令分流，恢复后全绿；证据落 `.local/`。（证据：`.local/missions/require-list-marker-separator-dec05/reverse-red/{m1,m2,m3,m4}-*.log` 均 exit 1，`green-*.log` exit 0）
- [ ] 3.4 真机场景 PASS，证据落 `.local/acceptance/`；未跑不得记 native PASS。（待主会话跑 895 / 894；本 mission 未操作安装版）
- [ ] 3.5 节点 2 五态与失败四类归因记录完成；独立评审、归档前对账、归档提交后 `--archived` 审计与 CI 终态齐后方可收口。（五态与归因已写入 proposal 节点 2；独立评审 / 归档不在本 mission scope）
