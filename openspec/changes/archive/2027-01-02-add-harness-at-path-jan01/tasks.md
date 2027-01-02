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
- [x] 2.4 新增断言逐条反向必红实测。读数 `/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/jan01/at-path-reverse-red.md`：原始读数（实现期三轮，`6e8d8f47` / `08e7110f`+`4e8cdcff` / `3fa71878`）由作者 2027-01-02 从当时会话誊写，单测读数当时未落盘，只有 4 份视觉日志（`/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/jan01/at-path-reverse-red/original-session/`）；2027-01-02 在 master `d5b0f293` 上经 `scripts/visual/mutation-check.sh` 重做 32 条，29 条判红，3 条没抓到：u19 / u20（增量新建 / 删除不推进树版本，即评审 r3 P3-1 的缺口，补测在未合并分支 `test/at-path-empty-dir-jan02` @ `f8f9f371`，该分支上两处变异各自判红）、v05（点击候选不先挪游标到被点行，视觉场景只点第一行，断言覆盖缺口，产品行为正确，补测在同一分支做）

## 人工步骤

- 无：本 change 的真机项只是新增场景 1360 并过 `--check`，真机跑批由编排方合并后用已批的测试版统一做；2027-01-01 预检读数「已批 0 · 仅某会话 0 · 未批 0 · 未知 0」，无需人点同意

## 3. AI 入口

- [x] 3.1 更新 `scripts/lumir-skill-capabilities.json` 的 harness 摘要（`@` 只插入 vault 路径文本），重新生成 `lumir` skill 并 `--check`

## 4. 验证

- [x] 4.1 `npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` 通过
- [x] 4.2 `scripts/gate.sh visual`：作者分支整档只跑过一次（13:34，按时间对应 `7220f6c2` 之前的 tip，日志未写 HEAD）：`GATE RESULT: 18/19 PASS（SKIP 0，沿用 0）`，红项 unit-tests（userEvent 归类未登记，`7220f6c2` 补登记后 quick `GATE RESULT: 17/17 PASS（SKIP 0，沿用 0）`），`/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/jan01/at-path-gate-visual.log` / `at-path-gate-quick.log`；tip `3fa71878` 上 quick `GATE RESULT: 17/17 PASS（SKIP 0，沿用 0）`（`/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/jan01/at-path-r2-quick.log`，日志头 `HEAD=3fa71878…`）与定点视觉（`at-path-r2-visual.log`，跑道汇总 exit=0）。整档最终证据取合并树，见 `proposal.md` 节点 2 machine PASS 行
- [x] 4.3 节点 2 记录按五态表填写（归档时执行）
