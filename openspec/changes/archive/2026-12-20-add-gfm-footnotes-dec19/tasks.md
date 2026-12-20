# Tasks: add-gfm-footnotes-dec19

> 节点 1 已由 Alex 2026-12-19 通过（见 proposal「节点 1：提案评审」）。实现顺序：断言先行并做反向必红，再改实现。证据落 `.local/missions/add-gfm-footnotes-dec19/`。

## 0. 裁决落地

- [x] 0.1 节点 1 裁决原话与 D1–D3 结果已写进 proposal 顶部，spec delta 已按 D2 新方案调整

## 1. 机器断言先行

- [x] 1.1 解析单测：design §6「解析」「匹配」两行的合成 fixture 逐例比对（tests/unit/footnote-syntax.test.ts 19 例全绿）
- [x] 1.2 视觉场景（chromium + webkit-realua）：渲染、显露、手形三态、跳转落点、无 `link_open`、文档与历史不变（tests/visual/scenes/gfm-footnotes-dec19.spec.ts，chromium + webkit-realua；普查 activatable-census 编辑器正文 / 只读文档两面全绿）
- [x] 1.3a 引用列表：单引用直跳、多引用弹列表、⌘ 系直达、出发项预选与失效、文档改动作废、键盘合同（同上 spec 的引用列表四例：预选、失效、键盘、过期作废、⌘ 直达）
- [x] 1.3 约 1MB 合成长文档：定义在文末时最终出现链接样式，点击跳到正确定义（同上 spec「约 1MB 长文档」例）
- [x] 1.4 结构断言：脚注节点名只出现在解析扩展与适配函数两个文件（tests/unit/footnote-structure.test.ts）
- [x] 1.5 回扫并跑通既有断言：方括号文本、引用式链接、链接定义行、标准链接、`render-link.spec.ts`、`12-links.md`（gate quick 17/17 与 gate visual 全量回扫，见完工报告）
- [x] 1.6 新增断言逐条反向必红，红 / 绿读数落证据目录（单测 12 个变异全红：.local/missions/add-gfm-footnotes-dec19/unit-mutations.md；视觉 10 个变异 9 红，jump-history 变异为空操作（空插入不改文档）读数作废，见 visual-mutations.txt）

## 2. 实现

- [x] 2.1 `src/preview/footnote-syntax.ts`：lezer `MarkdownConfig`，接入 `src/editor.ts` 与 `src/preview/attachments.ts` 的解析配置（src/preview/footnote-syntax.ts）
- [x] 2.2 `src/preview/footnotes.ts`：适配函数与定义索引（D3 的裁决方案）（src/preview/footnotes.ts；后台补齐沿 ensureSyntaxTree 每拍 8ms）
- [x] 2.3 装饰层接入；跟随链路 `src/link-follow.ts` 接入脚注分支；指针手势与落点修正接入新元素（livePreview collectFootnotes；link-follow 脚注分支；手势沿用 pointerClickOutcome）
- [x] 2.4 引用列表：复用链接菜单浮层；出发位置内存记录与失效（src/link-menu.ts 的 list 形态；出发位置只存内存）
- [x] 2.5 `tests/unit/activatable-registry.ts` 登记编辑器正文与 vault 外只读文档两类元素（footnoteEntries 两个面各三条）

## 3. 文案

- [x] 3.1 引用列表读屏名与行号格式：从 `文案-Copy.md` 当前末位之后连续取号，`src/copy-data.ts` 与 `文案-Copy.md` 逐字一致（D1370–D1371）

## 4. 真机验收场景

- [x] 4.1 新增验收场景（合成 vault、合成标签）：点击引用跳到定义、点击定义标签跳回、无定义引用无动作（scripts/acceptance/scenarios/12f-gfm-footnotes-dec19.md（键盘路径；真机由编排方跑））
- [x] 4.2 `node scripts/acceptance/coverage.mjs` 与 `node scripts/acceptance/run.mjs --check` 通过（run.mjs --check：407 个场景静态校验通过）
- [x] 4.3 真机首跑 12f FAIL 的归因：**oracle 缺陷**（非产品缺陷 / 非环境 INVALID / 非 harness 能力缺口）。`open` 点左栏文件行后焦点留在文件树，`focusWindow` 只拿前台不聚焦编辑器，三个探测字符都没进文档（连不跳转的那步也没进，排除跳转失焦）。场景改为先 `clickEditor` 点首行行尾空白聚焦编辑器、⌃A 走 cgevent 通道、探测字符单独成步。复跑 `12f` 与 `12-links` 2/2 PASS（.local/acceptance/2026-12-19/12f-gfm-footnotes-dec19/status.txt）。产品侧另补视觉断言「⌘⏎ 跳转后焦点仍在 .cm-content 且可键入」作防线
- [x] 4.4 gate all 普查 editor-body「重新进入面后同一个手形元素」4 例红的归因：**产品缺陷**（本 change 的 3c709435 引入，二分：换回 cc6ded01 的 footnotes.ts 即绿）。打开 / 切换文档是把空文档整篇替换成新正文的一次 docChanged，P1 修复后它走了「按键映射」分支，旧索引映射后为空、要等 120ms 后台步才出链接样式——用户可见为打开文档时脚注晚一拍才上色，普查在这个窗口里重扫即判红。判据合理（重新进入后同一位置的手形元素应立即在场），未放宽。修复：整篇替换（唯一一段改动覆盖旧文档全长，含旧文档为空）按初次打开同一口径直接建索引；普通编辑仍只映射。消融：去掉该分支普查即红（.local/missions/add-gfm-footnotes-dec19/census-regression-ablation.md）；单测「整篇替换…立即可匹配」去掉分支即红（unit-mutations-r1-p1.md 末节）

## 5. 视觉基线（须 Alex 过目）

- [x] 5.1 三主题截图交 Alex 过目后再 `--update` 新 spec 基线；既有基线回扫（Alex 2026-12-20 原话「截图通过。」；下划线原话「用这个方案。」= eink 下可激活脚注加下划线，已实现并有视觉断言与反向必红（visual-mut-eink-underline.log），render-eink / reflist-eink 已重截。新 spec 只有结构 / 计算属性断言、无像素基线，无需 `--update`；既有基线由 gate visual 全量回扫全绿。Alex 2026-12-20 另授权原话「如果刚才看到的截图要更新基线，我授权你直接更新，不需要再等我」：核对后无基线需要更新——含脚注语法的 fixture 只有普查用的 tests/visual/fixtures/activatable-census/editor.md 与 readonly.md，引用它们的 activatable-census / fix-activatable-deviations 两个 spec 都没有像素截图，故未执行任何 `--update`，更新的 png 为空）

## 6. AI 入口

- [x] 6.1 豁免：脚注是 Markdown 语法渲染与文档内跳转，不新增 harness 工具 / 命令 / 参数；模型经既有读文件工具读到的原文已含脚注；`editor-live-preview` 已在能力索引中，`node scripts/gen-lumir-skill.mjs --check` 保持绿（未新增工具 / 命令；gate quick docs-check 通过）

## 7. 验证与节点 2

- [x] 7.1 `npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` 通过（gate quick 的 openspec-validate PASS）
- [x] 7.2 `scripts/gate.sh visual` 照抄 `GATE RESULT` 与退出码；性能项照 ADR 0002 读数（resident-memory 超阈为 master 既有问题，Alex 2026-12-19 裁决不处理）——`scripts/gate.sh all` at `ed56e019`：`GATE RESULT: 25/26 PASS（SKIP 0，沿用 0）` 退出码 1（同一跑 visual-regression PASS；唯一 FAIL perf-thresholds：resident-memory max=266.64MB > 250MB，归类环境/既有——master 既有问题，1.8.1 vs 1.8.3 构建同机 A/B 实测相等，Alex 2026-12-19 裁决不处理，非本 change 产物）；quick `GATE RESULT: 17/17 PASS（SKIP 0，沿用 0）` 退出码 0；远端 CI（ed56e019）perf / docs-check / visual / rust 全 success；日志副本 `/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/add-gfm-footnotes-dec19-evidence/gate-all-ed56e019.log`
- [x] 7.3 信息卫生：fixture、截图、文档只用合成标签与正文，提交前 text 级 grep 清扫（fixture 只含 src-a / src-b / missing / unused 等合成标签）
- [x] 7.4 节点 2 五态表与归档记录（归档阶段由编排方填：`proposal.md`「节点 2：归档记录」五态表 + 归档前五要件）