# Tasks: disable-external-quote-jan01

## 1. 实现

- [x] 1.1 查清现在 vault 外不弹钮是哪里挡的：`src/main.ts` 装配的 `activePath` 对 `EditorSession.external === true` 返回 `undefined`，`src/quote-gesture.ts` 的 `currentSelectionRect` 因此判无效选区；living spec（`harness`「摘录引用卡片」、`quick-open`「vault 外文本文件的只读打开」）均未写这条规则——规格漏写，按结论补 `harness` delta
- [x] 1.2 `src/quote-gesture.ts`：新增依赖 `activeExternal()`；外部会话时照常浮现钮、置 `aria-disabled="true"` + `title`（D1615）+ `aria-label`（D1616），不记录 last；click 处理器首行守卫禁用态；切回 vault 内会话复原可用态；语言切换经 `onRelabel` 重写
- [x] 1.3 `src/main.ts`：装配 `activeExternal`（判据与 `activePath` 同一个 `session.external`）
- [x] 1.4 `src/style.css`：`.quote-gesture-btn[aria-disabled="true"]` 字色 `--text-3`、`cursor: default`（`.lumir-link-suggest-item[aria-disabled]` 同配方）
- [x] 1.5 `文案-Copy.md` + `src/copy-data.ts`：D1615（悬停原因）/ D1616（读屏名），放在 D370–D374 摘录卡片族之后，沿革登记一行

## 2. 测试与验收场景

- [x] 2.1 `tests/unit/quote-gesture-axpress.test.ts`：外部会话钮浮现且为禁用态、点击不产卡不 dispatch 选区、切回 vault 内复原可用态
- [x] 2.2 新视觉场景 `tests/visual/scenes/quote-disabled-external-jan01.spec.ts`：aria-disabled / title / 读屏名 / 计算样式、点击 + 键盘 Enter / Space 不产卡不开面板不改文档、vault 内负向对照、dark + en 形态；两张新元素基线
- [x] 2.3 新真机场景 `scripts/acceptance/scenarios/1380-quote-disabled-external.md`（第二合成 vault 造外部文件，只写不跑，`run.mjs --check` PASS），重新生成 `COVERAGE.md`
- [x] 2.4 回扫既有场景：`m345-quote-card` / `m687-semantic-selection` / `quick-open` / 230b 不断言「vault 外无钮」，无需改

## 人工步骤

- 无：本分支不起、不操作任何 Lumir 实例；2.3 / 4.3 的真机跑批由编排方合并后统一执行，沿用已批的测试版身份，不声明新程序。开工预检 `node scripts/acceptance/preflight-human-steps.mjs --tasks openspec/changes/disable-external-quote-jan01/tasks.md`（2027-01-01，集成树上补）读数：`PREFLIGHT RESULT 已批 0 · 仅某会话 0 · 未批 0 · 未知 0  退出码 0`

## 3. AI 入口

- [x] 3.1 AI 入口：本 change 是编辑器选区上的鼠标手势的禁用态，不新增 / 修改 harness 工具、参数或模型可调用能力，按流程豁免；`harness` 已有 skill 索引，不改 `scripts/lumir-skill-capabilities.json` / `scripts/lumir-skill-exempt.json`；跑 `node scripts/gen-lumir-skill.mjs --check`

## 4. 验证

- [x] 4.1 `npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` 通过
- [x] 4.2 `scripts/gate.sh visual` 通过（照抄 `GATE RESULT` 原文行 + 退出码）：作者分支 `e099d0d8` 上 `GATE RESULT: 18/19 PASS（SKIP 0，沿用 0）`，`exit=1`，唯一红为 100k 列表用例（环境类，`/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/jan01/quote-disabled/lists-100k-env.md`）；合并树读数见 `proposal.md` 节点 2 machine PASS 行
- [x] 4.3 真机场景 1380 PASS（编排方合并后统一跑批）：master `d5b0f293` 构建的测试版上 PASS（`/Users/boxcounter/Code/Boxcounter/lumir/.local/acceptance/2027-01-02-jan01/1380-quote-disabled-external/status.txt`）；此前 `e0632c5c` 分支上也 PASS（`/Users/boxcounter/Code/Boxcounter/lumir/.local/acceptance/2027-01-01-jan01/1380-quote-disabled-external/status.txt`）
- [x] 4.4 新增断言逐条做反向必红实测，红 / 绿读数记进证据（`/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/jan01/quote-disabled/MUTATIONS.md`）
- [x] 4.5 改动面 grep 清扫仓库信息卫生（fixture 全为合成内容）
- [x] 4.6 节点 2 记录按 `proposal.md` 的五态表填写（归档时）
