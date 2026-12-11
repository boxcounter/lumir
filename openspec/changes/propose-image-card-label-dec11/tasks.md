# Tasks: propose-image-card-label-dec11

## 1. 文案与文案表

- [x] 1.1 `src/copy-data.ts` 与仓根 `文案-Copy.md`：D447 改为两列同形 `Image {n}`，更新条目的位置 / 角色 / 设计意图列与旧注释（删掉「含文件名」「M440」表述，不留新旧并存）
- [x] 1.2 同两处新增图片卡 `×` 钮读屏名条目（中「移除图片」、英 "Remove image"，编号取下一个空号），设计意图列写明「仅图片卡；引用卡与消息摘录卡仍用 D371」
- [x] 1.3 漂移门禁（`tests/unit/registry-drift.test.ts` 一族）全绿；新增单测：对 n = 1…20 断言 `t("D447", { n })` 与 `imageMentionText(n)` 逐字相等，并做反向必红（把 `en` 列临时改成 `Img {n}` 必须判红，恢复后判绿）

## 2. 渲染与刷新（`src/harness-panel.ts`）

- [x] 2.1 `imageCardMetaText` 改为接收编号与宽高，输出 `Image N · W×H`；宽高缺席只输出 `Image N`；编号 `null` 的防御分支回落字面 `Image`，不回落文件名
- [x] 2.2 `createImageCardEl`：文字行、缩略图读屏名、composer 单卡组名、恢复路径补记宽高全部改用新文本，卡片上任何位置不再出现内容寻址名；`×` 钮换新读屏名（`:5568`），引用卡的 `×`（`:5651`）不动
- [x] 2.3 `composerInlineCards` 的 `update` 回调补刷新文字行（`data-glyph` 与隐藏 span）与单卡组名；`label` 里图片的贡献改为 `Image N`
- [x] 2.4 `createImageOrdinalBadge` 读屏名改为 `Image N`；放大遮罩替代文本经缩略图读屏名自动跟随，核对 `openImageFromThumb` 的 alt 来源
- [x] 2.5 全文 grep 确认界面可见 / 可访问名 / 悬停提示里不再出现内容寻址名（粘贴图片无悬停提示、vault 引用图片悬停为 vault 相对路径）

## 3. 测试与场景回扫

- [x] 3.1 `tests/unit/harness-composer.test.ts:60-61` 与 `tests/unit/harness-thumb-cache.test.ts:1003` 改准
- [x] 3.2 视觉场景改准：`tests/visual/scenes/m440-harness-image-card.spec.ts`（:233、:254-255、:323、:402）、`tests/visual/scenes/m454-composer-image-mention.spec.ts`（:141、:143、:188）、`tests/visual/scenes/m633-image-quote.spec.ts`（:337-340）；补一条「删除重编同步文字行」与一条「中 / 英界面文字行逐字相同且与 `@` 插入文本一致」断言
- [x] 3.3 真机验收场景回扫并改准定位锚点：`scripts/acceptance/scenarios/` 的 127、128、129、135、138、148、222、720、911；再 grep `pasted-\[0-9a-f\]` 与「图片 N：」确认无遗漏。新锚点遵守 design.md §5（带宽高后缀或按钮角色加名字）；否定断言先造必须判红的输入
- [x] 3.4 新增或更新一个真机验收场景覆盖「粘贴两张图、删第一张、两张卡文字行与读屏名同步重编」（AGENTS.md 要求新功能 mission 附带验收场景一项）

## 4. 验证

- [x] 4.1 `npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` 通过
- [x] 4.2 `pnpm test` 与 `tests/visual` 的 tsc 通过；`scripts/gate.sh quick` 与 `scripts/gate.sh visual` 本地绿，报告照抄 `GATE RESULT` 原文行与退出码
- [ ] 4.3 6 张视觉基线（**停下待 Alex 过目**：当前 master 只有 m440 transcript + m454 transcript-numbered 2 张活跃基线，另 4 张 composer/error/broken/composer-numbered 是 master 既有孤儿基线；新旧截图已放 `/Users/boxcounter/Code/Boxcounter/lumir/.local/reviews/dogfood-dec11/baselines/impl-image-card-label-dec11/`，不执行 --update）（m440 四张、m454 两张）：先把新旧截图放到 `/Users/boxcounter/Code/Boxcounter/lumir/.local/reviews/dogfood-dec11/image-card-baselines/` 并停下报告，等 Alex 过目后再 `--update`，不得自行执行
- [ ] 4.4 真机验收场景（**只写不跑**：lead 明确「验收场景只写不跑」；3.3 与 3.4 场景已改准并通过 `--check` 静态校验，native PASS 留待真机批跑）（3.3 与 3.4 涉及的）PASS，证据落 `.local/acceptance/...` 的 `status.txt`
- [x] 4.5 新增 / 修改的断言逐条做反向必红实测：构造必须让它 FAIL 的输入（文字行不刷新、名字换回文件名、锚点放进输入区正文），判红后恢复再判绿，两次读数进证据
- [ ] 4.6 节点 2 记录（归档时由编排方填写；本 worker 不落节点 2 记录）按 `proposal.md` 的「节点 2：归档记录」五态表填写（口径见 `docs/process/openspec-workflow.md`「状态分列」）；失败项按「失败与 finding 归类」四类归因，不混算
