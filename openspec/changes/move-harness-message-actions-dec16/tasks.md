# Tasks: move-harness-message-actions-dec16

> 节点 1 已裁决（Alex 2026-12-16，经 lead 转述；见 proposal）。每组按「先写断言 → 反向必红 → 再改实现」排序。
> `openspec/specs/**` 活跃期只读，规格增量只写本 change 的 delta。

## 1. 先写合同的机器断言

- [x] 1.1 新增 `tests/visual/scenes/harness-message-action-row-dec16.spec.ts`，文件头写 `// Guards: openspec:harness/消息底部操作行` 等指向本 change 的 requirement；不并入既有 spec 的理由写在文件头（需要独立 fixture 的两轮 + 流式 + 终态矩阵）
- [x] 1.2 结构断言：终态消息的 `.lumir-hp-msg-actions` 是消息直接子节点且位于最后一个正文 / 工具块之后；who 行无 `.lumir-hp-when`；操作行内容按「assistant = 时间 + 复制 / 最后一条用户 = 时间 + 复制 + 撤回 / 其它用户 = 时间 + 复制」区分；时间 label 与 `data-ts` / `data-when-form` 正确
- [x] 1.3 显隐断言：最新一轮 `opacity:1` + `pointer-events:auto`；更早消息默认 `opacity:0` + `pointer-events:none` 且仍占高；hover 显示；Tab 聚焦更早消息的复制钮使该消息操作行显示（`:focus-within`，不依赖 hover）；隐藏 / 显示前后消息几何逐值不变；隐藏态预留区 `elementFromPoint` 不命中按钮
- [x] 1.4 流式 / 终态断言：流式期间（text / reasoning / tool_call 之后）该轮 assistant 消息无操作行；done / aborted / error 后出现；「已停止」「未完成」「已按你的消息转向」在操作行内且与 when 同一行容器；只调工具无正文的轮次终态仍有 when、无复制钮
- [x] 1.5 几何 / 键盘断言：复制 / 撤回命中区 28×28、gap ≥ 2、不与任何消息文本矩形（含新增时间文本）相交；复制 success 变宽后不重叠；hover / success 前后布局稳定；`harness-action-targets-nov27.spec.ts` 既有口径继续绿
- [x] 1.6 逐条反向必红：把 when 放回 who 行 / 隐藏改 `display:none` / 隐藏态去掉 `pointer-events:none` / 流式期提前建操作行 / 标注落回正文末尾 / 去掉 `is-latest-round` 标记 / 去掉 `:focus-within` 显形 —— 每条判红后恢复判绿，红绿读数落 `.local/missions/move-harness-message-actions-dec16/`
- 备注：5 条变异（去 is-latest-round / 流式提前建操作行 / 标注挂回消息根 / 隐藏改 visibility:hidden / 去掉隐藏态 pointer-events:none）各判红后恢复判绿；读数 `.local/missions/move-harness-message-actions-dec16/mutations.md`。
- [x] 1.7 把新 spec 加入 `tests/visual/playwright.config.ts` 的 `webkit-realua` `testMatch`（CSS `:focus-within` / 命中 / Tab 序在 WebKit 有差异可能）；chromium 与 webkit-realua 各跑一次
- 备注：chromium 与 webkit-realua 各 7 passed（chromium 7/7、webkit-realua 7/7；命令 `LUMIR_VISUAL_STRUCTURAL=1 LUMIR_VISUAL_PORT=4418/4419 pnpm --dir tests/visual exec playwright test scenes/harness-message-action-row-dec16.spec.ts --project=…`）。

## 2. 实现：消息底部操作行

- [x] 2.1 `src/harness-panel.ts`：`createWhoLine` 只留角色；新增 `stampMessageMoment` / `whenLabelOf` / `ensureMessageActions` / `syncLatestRound`；`when` 节点移入 `.lumir-hp-msg-actions`（无 `· ` 前缀，保留 `data-ts` / `data-when-form`）
- [x] 2.2 `appendUserMessage` / `appendPendingSteerBubble` / `ensureStreamingMessage` / 恢复 assistant / aborted 无产出标记：在正确时机建操作行（流式不建、终态才建）；恢复路径 `ensureToolsBlock` 后操作行仍置尾
- [x] 2.3 `attachCopyButton` 改为把按钮放进操作行；`syncWithdrawButton` 改为挂到操作行的时间 + 复制之后（撤回仍只挂最后一条用户消息）；`--lumir-hp-copy-hit-w` / `syncCopyTargetWidth` 退场（flex gap 承担让位）
- [x] 2.4 `attachStoppedMark` / `attachIncompleteMark` / `attachSteerInterruptedMark` 改为把标注放进操作行（when 之后、按钮之前），不再另起一行；`steerMarkAnchor` 退场；文案与判定语义不变
- [x] 2.5 `refreshWhoLines`：重绘 who 角色 + 操作行 when（按 `data-ts` / `data-when-form`）；`applyLabels` 路径不变；`collectTranscriptMessages` / `message-quote-gesture.ts` 的 `metaOf` 改从消息根 `data-msg-ts` 取 `at`（流式期间也能归属）
- [x] 2.6 `src/harness-panel.css`：新增 `.lumir-hp-msg-actions` 与显隐规则（opacity + pointer-events + 预留高度）；复制 / 撤回改流内 flex 项（保留 28×28 命中盒 / 底板 / padding）；去掉逐按钮 hover 显隐；保留两个 `:focus-visible` 选择器与 `.lumir-hp-withdraw:disabled` 规则原文不动
- [x] 2.7 全仓回扫旧假设：`grep` `lumir-hp-who .lumir-hp-when` / `lumir-hp-copy-hit-w` / `steerMarkAnchor` / 直接子节点 `lumir-hp-copy` 等，源码与注释一并改准（REVIEW.md「设定类现状断言只读一句话」）

## 3. 既有断言改准

- [x] 3.1 `tests/visual/scenes/m351-harness-visual-fidelity.spec.ts`：读底部操作行 when；who 行只断角色；补充「who 行无 when」
- [x] 3.2 `tests/visual/scenes/harness-typography-nov23.spec.ts`：when 的计算样式改从操作行节点读；`who` 仍断 10.5px / 4px
- [x] 3.3 `tests/visual/scenes/m460-harness-transcript-link-and-time.spec.ts`：时间读数仍由操作行 when 给出；`data-when-form` 断言不变
- [x] 3.4 `tests/visual/scenes/m383-harness-thinking-order.spec.ts`：终态 `msgChildClasses` 末尾为 `lumir-hp-msg-actions`（流式期无）；复制点仍先 hover 消息
- [x] 3.5 `tests/unit/harness-steer-wiring.test.ts`：`attachSteerInterruptedMark` 落位改为操作行内；`steerMarkAnchor` 行为用例随移除更新；其余源码结构断言如受影响一并改准
- [x] 3.6 单跑既有 `harness-action-targets-nov27.spec.ts`、`harness-withdraw-message-nov26.spec.ts`、`m363-harness-thinking.spec.ts`、`m347-harness-composer.spec.ts` 验证未受破坏，有合理假设变动逐条改准

## 4. 验收、AI 入口与文档

- [x] 4.1 **AI 入口**：本 change 只改 harness 消息的呈现与操作行落位，不新增 harness 模型可调用的工具或用户可经对话触发的能力；`harness` capability 已在内置 lumir skill 覆盖（`src-tauri/src/harness/skills/lumir/SKILL.md` 的 harness 段），无新正文需生成——保留 `node scripts/gen-lumir-skill.mjs --check` 绿
- [x] 4.2 **新增/更新验收场景**：`scripts/acceptance/scenarios/` 新增真实 WKWebView 场景（→终态后操作行出现、可访问名在 AX、最新一轮常驻；下一轮后上一轮默认隐藏、hover / Tab 聚焦显形；流式期间无操作行）；若 AX 读不到计算样式 / 显隐，按既有只读 dev-only 探针先例补只读探针（不改 DOM / 焦点 / 选区），同步 `COVERAGE.md` 与 `--check`，并做反向必红
- 备注：场景 `1304-harness-message-action-row-dec16` 已写入（stream fixture；AX count 判复制/撤回钮数：流式中 1/3 → 终态 2/4 → 流中停止 6，撤回钮恒 1）。真机运行与证据见 5.5。
- [x] 4.3 `scripts/acceptance/README.md` / `COVERAGE.md` 按新增场景与探针（如有）同步；`bash scripts/acceptance/check-suite.sh` 通过
- 备注：`node scripts/acceptance/coverage.mjs` → 393 场景 / 327 item；`node scripts/acceptance/run.mjs --check` 通过（393）。未新增 probe。
- [ ] 4.4 视觉基线：先 `scripts/visual/run.sh` 拿到受影响基线清单，把旧 / 新截图放 `.local/reviews/harness-message-action-row-dec16/` 并停下报告；Alex 过目后才 `--update` / `--update-all` 并提交；按 `git log -1 -- <png>` 核对含该元素的整页基线一并更新
- [x] 4.5 文档回扫：`docs/specs/pointer-targets.md` 等提及复制 / 撤回显隐的段落如有旧假设，一并改准（只改被本条推翻的句子，不扩写）

## 5. 验证

- [x] 5.1 `npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` 通过
- [x] 5.2 `bash scripts/docs-check.sh` 通过（含 Guards 解析、归档对账、lumir skill 一致性）
- [ ] 5.3 `scripts/gate.sh quick` 绿，照抄 `GATE RESULT` 原文行 + 退出码
  - 备注（2026-12-16，子代理沙箱）：`scripts/gate.sh quick` 最终读数 `GATE RESULT: 15/17 PASS（SKIP 0，沿用 0）`，退出码 1（`.local/missions/move-harness-message-actions-dec16/gate-quick-r2.log`）。2 个 FAIL 均为本会话沙箱的环境限制，不是本 change 面：cargo-test（sandbox_apply EPERM / AppleScript privilege violation 等，全部在 sandbox_escape/fs_io）、perf-fixture-tests（/bin/ps EPERM；base 9b654153 的 git archive 上同样复现）。unit-tests 已从首跑的 1 个 fake-DOM 兼容失败修到全绿（2906 pass）；docs-check / openspec-validate / tsc 全绿。需由编排方在非沙箱环境复跑确认全绿。
- [ ] 5.4 `scripts/gate.sh visual` 绿（基线更新经 Alex 过目之后），照抄 `GATE RESULT` 原文行 + 退出码
  - 备注：已跑 `scripts/visual/run.sh`（`visual-r2.log`）→ parallel 2150 passed；serial 1053 passed / 11 failed。10 个是预期基线差（9 `harness-typography-nov23` + 1 `m351` messages），另 1 个 `m423` 钳制前提被操作行占高打破已改（复跑 15 passed）。旧/新截图在父工作树 `.local/reviews/harness-message-action-row-dec16/README.md`，等 Alex 过目后才 `--update` / `--update-all` 并复跑至全绿。
- [ ] 5.5 真机验收场景运行 PASS，证据 `.local/acceptance/...`（场景 id + `status.txt`）
  - 备注：场景 `1304-harness-message-action-row-dec16` 已写、`--check` 通过；真机跑在本会话沙箱被 `spawnSync /bin/ps EPERM` 阻断（退出码 2、无证据，`.local/acceptance/acceptance-1304-run1.log`），需在非沙箱环境执行 `LUMIR_CU_BIN=$PWD/scripts/acceptance/drivers/dsh/bin.mjs node scripts/acceptance/run.mjs 1304`。
- [x] 5.6 新增 / 修改断言逐条反向必红红绿读数落 `.local/`
- [ ] 5.7 节点 2 记录按 proposal「节点 2：归档记录」五态表填写（implemented / released / machine PASS / native PASS / archived）；失败项按四类归因
