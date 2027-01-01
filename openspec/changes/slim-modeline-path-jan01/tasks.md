# Tasks: slim-modeline-path-jan01

## 1. 实现

- [x] 1.1 删除 modeline 路径段：`src/shell.ts` 不再建 `.modeline-path`，`src/main.ts` 删除 `syncDirtyIndicator` 及其三处调用（前台切换、语言重绘、dirty 回调）
- [x] 1.2 `src/style.css`：删除 `.modeline-path` 规则与 `.modeline-section::before` 的「›」
- [x] 1.3 文案：删除 D207「无当前文件 / No file open」（`src/copy-data.ts` + `文案-Copy.md`，编号不复用），相关沿革注记改准
- [x] 1.4 vault 外只读标签的悬停提示：核对现状已是完整绝对路径 + 只读原因（`src/tabs.ts` 的 `renderTabs`；`tests/unit/tabs.test.ts` 已钉），普通标签提示不变——无代码改动

## 2. 测试观测点迁移

- [x] 2.1 新增 `tests/visual/scenes/current-doc.ts`：当前文件 = 活跃 pane 选中态标签的 `data-path`（双 pane 按树高亮解析，读不到判红）；未保存 = 该标签 dirty 点；无当前文件 = 树无高亮 + modeline 右段清空
- [x] 2.2 视觉场景里全部 `.modeline-path` 读数改到 2.1 的 helper；把 `.modeline-path` 当「点浮层之外」落点 / 非可编辑对照面的，改用 `.modeline-meta`
- [x] 2.3 `restyle-skeleton.spec.ts`：左段只剩 `.modeline-section`、modeline 不含文件名、段首伪元素为 none
- [x] 2.4 真机场景：更新 14 / 19 / 29 / 34 / 50 / 79 / 119 / 707 / 885 中读 modeline 路径或「无当前文件」的判据；新增 1385（不显示路径、未保存只在标签）；`COVERAGE.md` 重新生成
- [x] 2.5 AI 入口：豁免——本 change 只删 modeline 的显示段，不新增 / 修改 harness 工具或模型可调用能力；涉及的 capability 已有 skill 索引，不改 `scripts/lumir-skill-capabilities.json` / `scripts/lumir-skill-exempt.json`；`node scripts/gen-lumir-skill.mjs --check` 随 docs-check 跑

## 人工步骤

> 开工预检 `node scripts/acceptance/preflight-human-steps.mjs --tasks <本文件>` 读数（2027-01-01，rebase 后）：
> `PREFLIGHT RESULT 已批 0 · 仅某会话 0 · 未批 0 · 未知 0  退出码 0`。

- 无：真机跑批由编排方合并后用已批的测试版统一执行，本 change 不声明新程序，预检 0 项

## 3. 验证

- [x] 3.1 `npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` 通过
- [x] 3.2 `scripts/gate.sh visual`：分支整档 18/19（唯一红项为 master 上已过期的 9 张整页基线），追加更新后两个 spec 重跑全绿；合并树整档由编排方统一跑（读数见 proposal 节点 2）
- [x] 3.3 反向必红：helper 与骨架断言在「路径段加回 / dirty 判反 / 指错文件」三种变异下判红，恢复后判绿（读数 `.local/missions/jan01/modeline-slim/`）
- [x] 3.4 视觉基线：含 modeline 的 34 张基线因左段变化更新，Alex 2027-01-01 12:00 看过改前 / 改后截图，回复「两组截图都可以」；另 9 张在 master 上已过期的整页基线由编排方按在先裁决放行后更新（读数 `.local/reviews/jan01-modeline-slim/extra-9/README.md`）
- [x] 3.5 真机场景 1385 与更新过的场景跑批（lead 合并后统一跑）：1385 / 14 / 19 / 29 / 34 / 50 / 79 / 119 / 707 / 885 的 `status.txt` 均为 PASS（50、707 首跑 FAIL，按环境类复跑 PASS），指针见 `proposal.md` 节点 2
- [x] 3.6 节点 2 记录按 `proposal.md` 五态表填写
