# Tasks: add-eink-error-markers-dec11

> 状态：提案阶段，未实现。以下任务在节点 1 通过后开工；裁决点结果不同时先改写本表。

## 1. 共享样式层（eink 档）

- [ ] 1.1 在 `src/style.css` 的 eink 档新增错误标记的共享规则（左条 3px / 5px、字重、「✕」生成内容），不新增色值与灰度
- [ ] 1.2 `src/settings-panel.css`：字段错误句、行级错误句、错态输入框 2px、横幅 5px 左条、底栏错误状态取共享规则
- [ ] 1.3 `src/harness-panel.css`：`.lumir-hp-error` 与 `.lumir-hp-imgcard.is-error` 取共享规则
- [ ] 1.4 其他面（文件树重命名错误、崩溃备份横幅、退出确认失败状态）取共享规则，逐面核对
- [ ] 1.5 light 与 dark 计算样式与改动前逐值相同（结构断言）

## 2. 设置面板指引

- [ ] 2.1 汇总横幅：列出每处错误（字段显示名加原因），点击跳转并聚焦，粘顶
- [ ] 2.2 底栏错误态与「转到第一处」「转到说明」动作；写盘失败改为底栏错误态加粘顶横幅
- [ ] 2.3 新增文案键（中英各一）进文案表，并过现有文案门禁

## 3. harness 错误行

- [ ] 3.1 错误行标记；错误之后追加内容时标记保持
- [ ] 3.2 重试钮位置与样式回归

## 4. toast 错误档

- [ ] 4.1 `ToastTone` 增加 `error`，DOM 与 `success` 对称，停留时长按裁决点 4
- [ ] 4.2 `errorText(...)` 调用点逐个归类（列清单并附证据），失败出口切到 `error` 档

## 5. 验收场景与视觉

- [ ] 5.1 新增 / 更新 `tests/visual/scenes` 结构断言（eink 标记、light 与 dark 不变、汇总横幅、写盘失败、toast 档与时长）
- [ ] 5.2 新增 / 更新真机验收场景（`scripts/acceptance`），真机时段另行申报
- [ ] 5.3 受影响的 eink 视觉基线候选截图送 Alex 过目，批准后才 `--update`
- [ ] 5.4 本地跑 `scripts/gate.sh visual`（动过 `src/style.css`）

## 6. 验证

- [ ] 6.1 `npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` 通过
- [ ] 6.2 `scripts/gate.sh quick` 与 `scripts/gate.sh visual` 的 `GATE RESULT` 原文行记入证据
- [ ] 6.3 新增 / 修改的断言逐条做**反向必红**实测：构造必须让它 FAIL 的输入（删掉 eink 标记规则 / 把标记误加到提示句 / 去掉汇总横幅的某一条），实测判红；恢复输入后判绿。两次读数记进证据。
- [ ] 6.4 节点 2 记录按 `proposal.md` 的「节点 2：归档记录」五态表填写（口径见 `docs/process/openspec-workflow.md`「状态分列」）implemented / released / machine PASS / native PASS / archived；失败项按「失败与 finding 归类」四类归因，不混算。
