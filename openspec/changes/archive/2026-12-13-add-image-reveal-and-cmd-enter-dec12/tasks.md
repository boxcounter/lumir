# Tasks: add-image-reveal-and-cmd-enter-dec12

## 1. 探针与提案

- [x] 1.1 探针（chromium + webkit-realua）：↑/↓ 落点、并显排版、套链接图片的单击；读数 `.local/missions/add-image-reveal-and-cmd-enter-dec12/probe.md`
- [x] 1.2 提案、design、四份 delta；节点 1 记 Alex 2026-12-12 采纳（C + ⌘⏎ 合并立项；套链接图片外层链接优先、C 覆盖）

## 2. 失败测试先行

- [x] 2.1 新视觉场景 `tests/visual/scenes/image-reveal-dec12.spec.ts`，加入 webkit-realua 名单；未改 `src/` 时两引擎 32 红（`01-red-new-spec.log`）
- [x] 2.2 单测 `tests/unit/image-ref-at.test.ts`：`imageRefAt`、`standardLinkAt` 穿透图片节点；未实现时红（`01-red-unit.log`）
- [x] 2.3 登记表先改期望值（编辑器图片 `cmdEnter: 查看`；四条图片 widget 的显露策略），未实现时普查 / 对账红

## 3. 实现

- [x] 3.1 `livePreview.ts`：并显落装饰函数；Image 分支、嵌入分支、链接显露分支共用
- [x] 3.2 `links.ts`：`linkOfNode` 穿透图片节点；新增 `imageRefAt`
- [x] 3.3 `image-activation.ts`：`<img>` → viewer 登记、`openImageAt`；`enterSource` 识别并显态
- [x] 3.4 `link-follow.ts`：`followAt` 链接先于图片，组合期不打开
- [x] 3.5 `table-fullscreen.ts`：快照清理摘掉 `.cm-lp-image-source`
- [x] 3.6 文案 D632 / D302（`src/copy-data.ts` + `文案-Copy.md`）
- [x] 3.7 `docs/specs/replace-widget-contracts.md` 同步；`docs/backlog.md` 删「图片行显露口径」条

## 4. 验证

- [x] 4.0 合并本地 master（`f64bbe7b`，含 fix-bracket-bare-url-link-dec12 / fix-emphasis-nested-inline-dec12）：冲突两处按「外层链接优先」与 master 的 `standardImageTarget` 判据合并，单测 2800 全过

- [x] 4.1 新场景两引擎全绿（`.local/missions/add-image-reveal-and-cmd-enter-dec12/02-green.log`，32 passed）；受影响既有场景回扫（图片 / 链接 / 普查 / 快照相关 13 份 spec，`03-related.log`，284 passed / 1 skipped）
- [x] 4.2 新增 / 修改的断言逐条做**反向必红**实测（`scripts/visual/mutation-check.sh`），红 / 绿两次读数进证据（汇总 `.local/missions/add-image-reveal-and-cmd-enter-dec12/04-mutations-readings.md`；m10 只在 webkit-realua 红，符合预期）
- [x] 4.3 显露态切换的渲染读取次数实测（design 第 3 节的代价），读数写回 design 第 3 节（进出显露 0 次重读；显露态每次改原文 +1）
- [x] 4.4 新像素候选截图放 `/Users/boxcounter/Code/Boxcounter/lumir/.local/reviews/dogfood-dec11/baselines/add-image-reveal-and-cmd-enter-dec12/`，编排方 2026-12-12 依 Alex 授权过目放行后 `--update` 生成两张元素级基线（普通 / 套链接图片的并显态，chromium）；反向必红：widget 挂回引用起点 → 两条像素断言红（`07-pixel-reverse.log`），恢复后绿（`07-pixel-green.log`）
- [x] 4.5 真机场景 `222h-editor-image-reveal-cmd-enter-dec12` PASS（`e01f9446`，`.local/acceptance/2026-12-12/image-reveal-r2/`）；首轮 222h + 6 回扫 7/7 PASS（`48c0e05e`，`.local/acceptance/2026-12-12/image-reveal/`）
- [x] 4.6 `npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` 通过
- [x] 4.7 门禁：`scripts/gate.sh visual`（含 quick 全部项，tip `d4081d44`）`GATE RESULT: 17/17 PASS（SKIP 0）`，退出码 0（`.local/missions/add-image-reveal-and-cmd-enter-dec12/12-gate-visual.log`；visual-regression 3087s，Playwright 16 skipped  2998 passed (51.4m)，日志 `12-gate-visual-regression.log`）；此前 quick `GATE RESULT: 15/15 PASS（SKIP 0）`，退出码 0（`10-gate-quick.log`，合并 master 之前的 tip）
- [x] 4.8 节点 2 记录已按 `proposal.md` 五态表填写（口径见 `docs/process/openspec-workflow.md`「状态分列」），见 proposal.md

## 5. 评审 r1 返修（`.local/reviews/dogfood-dec11/review-image-reveal-r1.md`，对 `48c0e05e`）

- [x] 5.1 P2-1（编排方裁修法一）：强调显露时其中的图片（含套链接）并显，链接分支与强调分支共用 `revealImagesIn`；失败测试先行两引擎红（`.local/missions/add-image-reveal-and-cmd-enter-dec12/20-r1-red.log`），反向必红 r1（去掉强调分支的并显）两引擎 4 红（`22-mutation-r1-emphasis-no-reveal.log`）
- [x] 5.2 P3-1：widget → 引用的反查改按 CM 位置映射 + `imageRevealAnchor`（design 第 5 节）；首尾紧贴相同图片的 ⌘⏎ 与双击断言，反向必红 r2（先按文本认渲染态）两引擎红（`22-mutation-r2-text-match-first.log`）
- [x] 5.3 P3-2：`pushImageRef` 注释按实测改准；「光标走进引用」补「进出显露同一 `<img>`、读取计数不变」，反向必红 r4（eq 恒假 + 不原地更新）两引擎红（`22-mutation-r4-always-rebuild.log`）
- [x] 5.4 P3-3：显露态 alt 内合成组合输入（`ImageWidget.updateDOM` 原地更新，组合期不重建不重读），反向必红 r3（updateDOM 恒 false）两引擎红；跨图片非空选区（原文显露、选中底色、复制内容），反向必红 r5（并显判据恒假）两引擎红、期望值改一字两引擎红（`23-copy-reverse.log`）；真机 222h 加「跨图片拖选」一步（起止点待首次真机校准）；真实输入法手感已在编排方的 Alex 清单（`.local/reviews/dogfood-dec11/pending-for-alex.md`）
- [x] 5.5 合并本地 master（`660ef916`，无冲突）；delta 补「强调系祖先内的行内构造渲染不变量」MODIFIED（图片随强调显露时并显）；master 的 `emphasis-nested-inline-dec12.spec.ts` 显露矩阵图片用例按新口径改判（理由写在提交 `63ed85ad`），反向必红 r1b 红（`26-mutation-r1b-emphasis-matrix.log`）
- [x] 5.6 quick `GATE RESULT: 15/15 PASS（SKIP 0）`，退出码 0（`24-gate-quick-r1.log`）；相关 15 份 spec 两引擎 330 passed / 1 failed（显露矩阵，改判后单跑绿 `26-emphasis-matrix.log`）/ 2 skipped（`25-related-r1.log`）
- [x] 5.7 整档 visual（排队 + 持锁，tip `51f973a7`）`GATE RESULT: 17/17 PASS（SKIP 0）`，退出码 0（`.local/missions/add-image-reveal-and-cmd-enter-dec12/28-gate-visual-r1.log`；visual-regression 2901s，Playwright 16 skipped  3008 passed (48.3m)）
