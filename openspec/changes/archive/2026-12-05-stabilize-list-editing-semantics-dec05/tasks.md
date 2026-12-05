# Tasks: stabilize-list-editing-semantics-dec05

## 1. 节点 1 后落实行为合同

- [x] 1.1 将批准的混合路线、活动行 `1.` / `1. ` 候选、多行块级降级与 Enter 结构连续性写入 `docs/specs/lists.md`；若 Alex 修改裁决点，先同步 proposal 与 spec delta。
- [x] 1.2 在 Enter 命令中保证已有列表拆分后的结构连续性；必要空行、拆分和编号重排为同一事务，一次 undo 完整还原。
- [x] 1.3 统一活动行有序空 marker 的候选反馈，并实现多行裸 marker 块的整块原文降级；渲染、导航与命令继续共用同一 marker 判定。

## 2. 模型与自动化覆盖

- [x] 2.1 更新独立编辑参照模型与状态迁移矩阵，新增「操作后语义结构」和「块级呈现终态」判据；不得从生产输出反抄期望值。
- [x] 2.2 新增／更新单元测试，覆盖 `.`／`)` × 顶层／引用／嵌套／「引用 × 外层列表」组合 × 文档首部／空行后／段落后、marker 输入阶段、caret 位置、单项／多项、精确文档与选区、列表与祖先容器归属、目标列表与祖先列表的预期松紧、一次 undo / redo。
- [x] 2.3 明确验证无空格 `1.` / `1)` 候选的 Enter 退出、内容起点 Backspace、水平原子导航与 IME 边界，确保装饰与命令同源。
- [x] 2.4 新增／更新 Chromium 真编辑器场景，覆盖两条 dogfood 路径、稳定终态、可见逐行 marker 数量、无混排、行高与 padding；直接装载 `aaaa\n1.\n2. bbbbbbb\n3. ccccccc` 独立验证多行整块原文降级，并覆盖 `para\n2. abc` 的既有裸行续行，全部使用合成 fixture。
- [x] 2.5 新增／更新真机验收场景，覆盖 WKWebView 的精确文档、选区、保存载荷、一次 undo 与截图证据；回扫既有列表 Enter 场景是否仍声明旧期望。

## 3. 验证与收尾

- [x] 3.1 `npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` 通过。
- [x] 3.2 `pnpm test`、相关 Chromium 场景与 `scripts/gate.sh quick` 通过；涉及视觉实现时按视觉门禁纪律跑本地像素层。最终 quick `GATE RESULT: 13/13 PASS（SKIP 0）` exit 0（`gate-quick-final-a773be07.log`）；完整 visual `GATE RESULT: 15/15 PASS（SKIP 0）` exit 0（`gate-visual-final-a773be07-r2.log`）；全量单测（串行）2366/2366；目标 Chromium 11/11。
- [x] 3.3 新增／修改的断言逐条做反向必红实测：分别破坏通用新项规范化、原项前缀校正、loose 新 item 行起点、新 item 分隔补回、首项合法化空行、无空格候选识别、多行一致性降级和一次 undo，确认对应断言判红；恢复后判绿，红／绿读数落 `.local/`。
- [x] 3.4 真机验收场景 PASS，证据落 `.local/acceptance/`；未跑不得记 native PASS。
  - 最终 894 PASS 31 断言 / 0 失败：`/Users/boxcounter/Code/Boxcounter/lumir/.local/acceptance/2026-12-05-list-semantics-final-a773be07/894-list-edit-continuity-dec05/status.txt`。
  - 最终 153 PASS 21 断言 / 0 失败：`/Users/boxcounter/Code/Boxcounter/lumir/.local/acceptance/2026-12-05-list-semantics-final-a773be07/153-ordered-list-auto-mode/status.txt`。
  - 历史（返修前）：894 首轮 FAIL 归因场景 oracle / 驱动缺陷，修正 `85174386` 后 r2 PASS；153 PASS。旧结果不作为当前最终状态。
- [x] 3.5 节点 2 记录按 workflow 五态与失败四类归因填写；独立评审 clean / merge、门禁与真机证据、归档前规格对账（archive-check 门禁模式 / validate / 队列唯一）完成。
- [x] 3.6 归档提交 `b0454d9e` 后执行 `node scripts/openspec-archive-check.mjs --archived stabilize-list-editing-semantics-dec05`，取得 `PASS（1 条 MODIFIED，对比 9 段；人工恢复 0 段，声明认领 0 段）`；实现合并 `65e616d8`，push / CI 由批次收尾执行。
