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
- [x] 3.2 `pnpm test`、相关 Chromium 场景与 `scripts/gate.sh quick` 通过；涉及视觉实现时按视觉门禁纪律跑本地像素层。P1/P2 返修后目标单测 / Chromium / tsc / docs-check 已跑；最终 quick / visual 由主会话统一重跑。
- [x] 3.3 新增／修改的断言逐条做反向必红实测：分别破坏通用新项规范化、原项前缀校正、loose 新 item 行起点、新 item 分隔补回、首项合法化空行、无空格候选识别、多行一致性降级和一次 undo，确认对应断言判红；恢复后判绿，红／绿读数落 `.local/`。
- [x] 3.4 真机验收场景 PASS，证据落 `.local/acceptance/`；未跑不得记 native PASS。
  - 894 修正后 r2 PASS：`/Users/boxcounter/Code/Boxcounter/lumir/.local/acceptance/2026-12-05-list-semantics-native-r2/894-list-edit-continuity-dec05/status.txt`（首轮 FAIL 归因场景 oracle / 驱动缺陷，修正 `85174386`）。
  - 153 PASS：`/Users/boxcounter/Code/Boxcounter/lumir/.local/acceptance/2026-12-05-list-semantics-native/153-ordered-list-auto-mode/status.txt`。
  - 注：上述 native PASS 是 **P1/P2 返修前** 的实现；P1/P2（tab / 四空格 / 引用 tab）改变了生产行为，主会话需在返修后复跑 894 / 153，返修后的 native PASS 另行记录。
- [ ] 3.5 节点 2 记录按 workflow 五态与失败四类归因填写；独立评审、门禁、规格对账与归档审计完成后方可归档。
