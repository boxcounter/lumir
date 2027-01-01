# Tasks: add-harness-at-path-jan01

## 1. 实现

- [x] 1.1 `src/path-mention.ts`：token 识别、候选构造（文件 + 目录、折叠子串、排序、上限 100）、插入文本（纯路径 / 目录尾斜杠 / 含空白包反引号）、状态转移与导航键
- [x] 1.2 `src/tree.ts` 增 `dirPaths()`（与 `hasDir` 同一份模型）；`src/main.ts` 注入 `mentionSources`
- [x] 1.3 `src/harness-panel.ts` 接线：浮层渲染、放置、键盘（导航 / Enter / Tab / Esc / ⌃G）、点击接受、IME 与失焦关闭；不破坏图片卡片 `@` 钮
- [x] 1.4 浮层登记 `src/popup-registry.ts`（候选类 `harness-path-mention`）与矩阵开场函数
- [x] 1.5 文案 D1580（候选 listbox 读屏名），`文案-Copy.md` 与 `src/copy-data.ts` 同步，放在 Skill 候选读屏名旁

## 2. 测试与验收场景

- [x] 2.1 单测 `tests/unit/path-mention.test.ts`（含「路径含空白时包反引号」）
- [x] 2.2 视觉场景 `tests/visual/scenes/harness-at-path-jan01.spec.ts`（插入形态、不触发读取、邮箱不触发、Esc 先收候选、浮层在面板内）；矩阵场景覆盖新候选类
- [x] 2.3 新增真机验收场景 1360（`scripts/acceptance/scenarios/1360-harness-at-path-jan01.md`），过套件契约自测；真机跑批由编排方合并后统一做
- [x] 2.4 新增断言逐条反向必红实测（读数见完工报告）

## 人工步骤

- 无：本 change 的真机项只是新增场景 1360 并过 `--check`，真机跑批由编排方合并后用已批的测试版统一做；2027-01-01 预检读数「已批 0 · 仅某会话 0 · 未批 0 · 未知 0」，无需人点同意

## 3. AI 入口

- [x] 3.1 更新 `scripts/lumir-skill-capabilities.json` 的 harness 摘要（`@` 只插入 vault 路径文本），重新生成 `lumir` skill 并 `--check`

## 4. 验证

- [x] 4.1 `npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` 通过
- [x] 4.2 `scripts/gate.sh visual` 全绿（GATE RESULT 原文见完工报告）
- [ ] 4.3 节点 2 记录按五态表填写（归档时执行）
