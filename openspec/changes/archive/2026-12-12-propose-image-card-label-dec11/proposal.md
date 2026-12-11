# Proposal: 图片卡片文字行改为「Image N · 宽×高」，文件名从界面彻底消失

- Change ID: `propose-image-card-label-dec11`
- 日期: 2026-12-11
- 角色: Alex Lee（评审/裁决），AI agent（起草）

## Why

harness 面板（应用内的 AI 对话面板）里粘贴图片后，卡片右侧的文字行显示 `pasted-3fa91c07d2b84e51.webp · 1440×900` 这样的内容。Alex 反馈这个文件名对用户没有信息价值，问有什么改进方法。

现状事实（代码与渲染取证，完整对比见备忘 `/Users/boxcounter/Code/Boxcounter/lumir/.local/reviews/dogfood-dec11/memo-02-pasted-image-card.md`）：

- 文件名是图片内容的 SHA-256 前 16 位拼成的内容寻址名（`src-tauri/src/fs_io.rs:2340-2342`），与粘贴时间、来源应用无关，人读不出任何含义。
- 文件名不承担用户任务：删除按卡片内部 id 定位（`src/harness-panel.ts:5575-5580`），放大复用缩略图已有的图像地址，模型看不到它。模型收到的只有一行文字「Image N」加图片本身（`src-tauri/src/harness/attachments.rs:273-282`，后端测试 `src-tauri/src/harness/llm.rs:4175-4195`）。它只是读缩略图字节和从留存恢复卡片时用的内部键。
- 卡片已经有编号徽标（缩略图左上角的 1、2、3），`@` 钮插入的是文字「Image N」（`src/quote-card.ts:236-238`），模型回复里也说「Image 2」。用户把模型说的「Image 2」对应到卡片，靠的是编号，不是文件名。
- 同一组件渲染 composer（输入区）与 transcript（消息历史）两处卡片（`src/harness-panel.ts:5496` 的 `createImageCardEl`，参数 `mode` 区分），改一处两处同时变。
- 引用卡与消息摘录卡的文字行都是人读得懂的出处（「文档名 · 标题」「对话 · 角色」，`src/harness-panel.ts:5228-5231`、`5243-5245`），图片卡是唯一显示机器哈希的卡。
- 同尺寸的整屏截图宽高相同，文字行在哈希之外只靠宽高，区分不了几张图（基于经验推测，未统计真实使用）。
- 读屏名也带着哈希：缩略图按钮的名字是「图片 1：pasted-…」（`src/copy-data.ts:1372-1375`，文案表条目 D447），规格明文要求读屏名含文件名（`openspec/specs/harness/spec.md:6603`）。
- composer 图片卡的 `×` 钮读屏名是「移除摘录」（`src/harness-panel.ts:5568`，文案 `src/copy-data.ts:838-841`），因为它复用了引用卡的文案。

## 裁决依据

Alex 2026-12-11 对备忘 02 的裁决（经编排方转述，下列各点为转述原文，不是 Alex 的逐字话语）：

> 图片卡：采纳方案 1，文字行「Image N · 宽×高」；编号文字固定英文 `Image N`（不随界面语言，理由：与模型回复、@ 插入的字符串逐字一致）；文件名界面彻底消失；宽高保留；窄面板截断接受现状；删除钮读屏名「移除摘录」改为图片专用文案，并入同一变更。读屏名是否也用固定英文：按「与可见文字一致」处理并在提案里写明理由。

这条裁决修订了 2026-10-10 的一条旧裁决：当时 Alex 看过原型后裁决文字行去掉「image ·」类型前缀、从文件名开始（`openspec/changes/archive/2026-10-11-harness-composer-image-paste/design.md:98-100`）。旧裁决的理由是类型前缀没有信息量，本次的判断标准相同：文件名同样没有信息量。

## What Changes

1. **文字行改为 `Image N · W×H`**（`harness` ADDED「图片卡片的文字行与可访问名」）：composer 与 transcript 两处同形。宽高缺席（从留存引用恢复、缩略图未读回）时只显示 `Image N`，读回后补记。`Image N` 固定英文，与 `@` 钮插入的文本、投递给模型的标签逐字一致。
2. **文件名从界面彻底消失**：可见文本、悬停提示、可访问名里都不再出现 `pasted-<hash16>.<ext>`。内容寻址名仍是卡片的数据身份（读缩略图、留存引用、草稿），只是不再显示。
3. **读屏名按「与可见文字一致」处理**：缩略图按钮名、放大遮罩里图片的替代文本、composer 卡的组名取 `Image N`（单张卡的组名取整行文字），同样固定英文，不含文件名。理由见 design.md「读屏名为什么也固定英文」：语音控制与读屏用户听到、说出的词应与屏幕所见逐字相同。
4. **编号变化时文字行同步重编**：删除前面的图片卡后，剩余卡的文字行、徽标、读屏名一起重算（现有重编路径只更新徽标与读屏名，不更新文字行，见 design.md）。
5. **`×` 钮读屏名改为图片专用文案**：中文「移除图片」、英文 "Remove image"，随界面语言。引用卡与消息摘录卡的「移除摘录」不变。
6. **两处既有 requirement 的整块修订**（`harness` MODIFIED）：「图片摘录到对话」里一个场景把「卡片显示 `pasted-<hash16>.jpg · W×H`」改为文字行 `Image N · W×H`；「harness 图片卡的放大查看」里的读屏名一句由「含 `Image N` 与文件名」改为「`Image N`，不含文件名」。

## Non-goals

- 不改卡片的数据模型、序列化占位元素、投递 parts、留存形状、草稿格式：内容寻址文件名仍是附件身份（`src/quote-card.ts:77-81`、`208-214`）。
- 不显示粘贴时间、文件体积，也不新增任何卡片字段（备忘 02 的方案 4，未采纳）。
- 不给 vault 引用进来的图片显示原文件名：那些图片的缩略图悬停提示显示的仍是 vault 相对路径（`src/harness-panel.ts:5521-5522`），保持不变。把原文件名持久化后显示在卡片上是另一个需求，不在本 change。
- 不处理窄面板下文字行被省略号截断：Alex 已裁决接受现状，文字行是单行省略（`src/harness-panel.css:2333-2341`）。
- 不改编号徽标、缩略图大小、`@` 钮、放大遮罩的行为，不改任何模型侧内容。
- 不改引用卡、消息摘录卡的文字与读屏名。
- 不修改原型 HTML（`design/prototypes/harness-composer-image-paste/index.html` 是历史原型，不动）。

## Impact

- 影响的 specs：`harness`（ADDED 一条「图片卡片的文字行与可访问名」；MODIFIED 两条「图片摘录到对话」「harness 图片卡的放大查看」）。
- 影响的代码：
  - `src/harness-panel.ts`：`imageCardMetaText`（:709-715）改为按编号和宽高生成；`createImageCardEl`（:5496-5589）里文字行、缩略图读屏名、composer 组名、恢复路径补记宽高；`composerInlineCards` 的 `update` 与 `label`（:5116-5129）补刷新文字行并去掉文件名；`createImageOrdinalBadge`（:5454-5460）读屏名；`×` 钮（:5568）换文案。
  - `src/copy-data.ts` 与仓根 `文案-Copy.md`：文案表条目 D447 由「图片 {n}：{name}」改为两列同形的「Image {n}」；新增图片 `×` 钮读屏名条目（中英各一，编号实现时取下一个空号）。D371 继续服务于引用卡。
  - 后端、绑定类型、投递协议不改。
- 需更新的测试与验收（合计较多，主要是把「文件名」这个定位文本换成「Image N」）：
  - 单元：`tests/unit/harness-composer.test.ts:60-61`（`imageCardMetaText` 断言）、`tests/unit/harness-thumb-cache.test.ts:1003`（读屏名断言）；新增一条单测钉死「文案表里的 `Image {n}` 与 `imageMentionText(n)` 逐字相等」。
  - 视觉场景（断言文字行 / 读屏名 / × 名）：`tests/visual/scenes/m440-harness-image-card.spec.ts`（:233、:254-255、:323、:402）、`tests/visual/scenes/m454-composer-image-mention.spec.ts`（:141、:143、:188）、`tests/visual/scenes/m633-image-quote.spec.ts`（:337-340）。
  - 视觉像素基线 2 张（当前 master 的实际活跃面）：`tests/visual/baselines/m440-harness-image-card.spec.ts-snapshots/m440-image-card-transcript-*` 与 `tests/visual/baselines/m454-composer-image-mention.spec.ts-snapshots/m454-image-card-transcript-numbered-*`。另 4 张历史基线（m440 composer / error / broken、m454 composer-numbered）在场景里已无 `expectScreenshot` 引用（`git log -1 -- <png>` 核对为 M454/M456 遗留），本 change 一并删除。基线 `--update` 是人肉裁决点：实现后先把新旧截图放到 `/Users/boxcounter/Code/Boxcounter/lumir/.local/reviews/dogfood-dec11/` 下停下，等 Alex 过目再更新。
  - 真机验收场景：这些场景用卡片上的 `pasted-<16位哈希>.webp` 当「卡片存在」的定位文本，必须改成新锚点：`scripts/acceptance/scenarios/` 下的 127、128、129、135、138、148、222、720、911（实现期用 grep 回扫其余场景）。其中 128 的否定断言（`not`）要先造一个必须让它判红的输入再提交（REVIEW.md「断言等价于子串，没有区分度」条）。
- 关联约束：界面语言面（`openspec/specs/ui-language/spec.md`）要求上屏文案经文案表取值，「两列同形」是其认可的不随语言变化形态，本 change 按此落地。性能合同（ADR 0002 第 6 条）与不改写源文件铁律（ADR 0003 第 3 条）不受影响。

## 节点 1：提案评审（2026-12-11 已通过，与提示条堆叠 change 合并成一个评审包送裁）

状态：Alex 2026-12-11 批准（原话：「批准。」；对下列解释或补充，lead 转述时列明并表示同意，Alex 随评审包一并批准）。裁决内容已在上文，本提案**解释或补充**了以下四点，请一并确认：

1. **悬停来源路径保留**：「文件名彻底消失」指内容寻址名。vault 引用进来的图片，缩略图悬停显示 vault 相对路径，这一行为保留（它是来源，不是文件名）。
2. **`×` 钮的新文案随界面语言**：中文「移除图片」、英文 "Remove image"。你的固定英文裁决针对的是 `Image N`；`×` 钮没有可见文字，读屏名按界面语言更自然。
3. **读屏名固定英文 `Image N`**：按「与可见文字一致」处理，理由见 design.md。
4. **实现方式的一处取舍**：卡片上的 `Image {n}` 走文案表（两列同形），再用单测钉死它与 `@` 插入文本、投递标签逐字相等。备选是直接复用生成 `@` 文本的函数，但那会让一处界面文案绕开文案表。取舍细节见 design.md。

## 节点 2：归档记录

口径见 `docs/process/openspec-workflow.md`「状态分列」与「失败与 finding 归类」；五要件与归档后强制完成步骤照 workflow 正文逐条填写。

### 状态分列

| 状态 | 值 | 证据指针 |
|---|---|---|
| implemented | 是（合并 `e5738204`；分支 `impl-image-card-label-dec11`：实现面评审 r1-delta clean 绑 `3329fb21`） | 实现 `7d41f8d9`…`7808775b`；评审文件 `.local/reviews/dogfood-dec11/review-image-card-r1-delta.md` |
| released | 否：本批不打包 | — |
| machine PASS | 是（quick 15/15 + visual 16/16） | gate quick `GATE RESULT: 15/15 PASS（SKIP 0）` exit 0（归档后 master 复跑，`CARGO_TARGET_DIR=/tmp/lumir-target-archivist`；评审 tip 时实现者报 14/14，合并 master 后 quick 增 IME settle 负载复核自测一项）；gate visual `GATE RESULT: 16/16 PASS（SKIP 0）` exit 0（评审 tip `3329fb21`，实现者报；reviewer 复跑单测 2486 pass / 结构层 27 条 / 像素层 17 条全过） |
| native PASS | 是：127 / 128 / 129 / 135 / 138 / 148 / 222 / 720 / 911 / 920 全 PASS（234 断言） | `.local/acceptance/2026-12-11/`（各场景 `status.txt` = PASS，索引 `summary.md`） |
| archived | 是（归档提交 `6e904d98`；`--archived` PASS） | `--archived` PASS（2 条 MODIFIED / 41 段 / 0 丢段），读数见「归档后」 |

### 五要件（归档前）

1. **方案已批准**：节点 1 Alex 2026-12-11「批准。」（与提示条堆叠 change 合并成一个评审包送裁；解释 / 补充四点随评审包一并批准），记录于 proposal「节点 1」节。实现期无静默扩 scope——diff 只含文字行 / 读屏名改 `Image N`、`×` 钮读屏名、场景锚点回扫、2 张基线更新 + 4 张孤儿基线删除，与「What Changes / Non-goals」一致（独立评审 r1 / r1-delta 逐项核对）。
2. **独立 reviewer**：非作者 reviewer，r1 needs-fix（`.local/reviews/dogfood-dec11/review-image-card-r1.md`）→ r1-delta clean / merge（无 P1/P2，`.local/reviews/dogfood-dec11/review-image-card-r1-delta.md`），评审 tip `3329fb21`。tip 之后 `7808775b` 只改场景 148 第③步 label 措辞（r1-delta P3-A 的「label 如实描述」方案，lead 直接提交，见 decision-log 23:40）。
3. **tasks 完成**：tasks.md 18 项全勾（4.4 真机 10 场景 234 断言 PASS、4.6 节点 2 记录已填）；无未勾项。
4. **门禁与真机证据**：见上表 machine PASS / native PASS 两行。2 张基线 `--update` + 4 张孤儿基线删除经 Alex 22:10 本批授权（lead 代为过目新旧对比，只差文字行，见 `.local/reviews/dogfood-dec11/decision-log.md` 22:36）。
5. **规格对账（归档前读数）**：harness 1 条 ADDED（`图片卡片的文字行与可访问名`）+ 2 条 MODIFIED（`图片摘录到对话`、`harness 图片卡的放大查看`）；`npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` PASS；`scripts/docs-check.sh` `docs-check: PASS`；`openspec-archive-check` 门禁模式 PASS（无静默丢段；归档队列唯一条目）；归档跟踪队列 `docs/backlog.md` 已落本 change 一条（唯一）。

### 归档后 — 2026-12-12：

- 合并提交：`e5738204`（`git merge --no-ff`，五要件指针见提交信息）。
- 归档提交：`6e904d98`（父提交 `e5738204`）；归档目录 `openspec/changes/archive/2026-12-12-propose-image-card-label-dec11/`，并入后的 living spec `openspec/specs/harness/spec.md` 一并提交；`docs/backlog.md` 归档跟踪条目随归档核销删除（git 历史即台账）。
- 包装器输出（`node scripts/openspec-archive.mjs propose-image-card-label-dec11`，exit 0）：`Task status: ✓ Complete`；`harness: update`（`+ 1 added`、`~ 2 modified`）；`Totals: + 1, ~ 2, - 0, → 0`；`Change 'propose-image-card-label-dec11' archived as '2026-12-12-propose-image-card-label-dec11'`；`openspec-links: PASS（校验 762 条相对链接，全部可达）`；`openspec-archive: PASS（归档完成，仓内相对链接门禁绿）`。
- 修链读数：`归档后修链 0 处（扫过 4 篇 Markdown / 0 条相对链接）`。
- `--archived`：`openspec-archive-check: PASS（openspec/changes/archive/2026-12-12-propose-image-card-label-dec11：2 条 MODIFIED，对比 41 段；人工恢复 0 段，声明认领 0 段）`（退出码 0，2026-12-12）。
- 合并 master 的 D 编号重编号：合并 master（table-selection 已占 `src/copy-data.ts` / `文案-Copy.md` 的 D1156–D1168）时，本 change 的 `×` 钮读屏名条目从 D1156 机械重编号为 D1169（语义「移除图片 / Remove image」逐字不变），`文案-Copy.md` 编号规则当前末位同步 D1168 → D1169 并补 D1169 沿革；`tests/visual/scenes/m454-composer-image-mention.spec.ts:154` 注释 D1156 → D1169。漂移门禁 `node tests/unit/run.mjs` 2587 pass / 0 fail 复核通过。
- 归档后门禁：`CARGO_TARGET_DIR=/tmp/lumir-target-archivist scripts/gate.sh quick` → `GATE RESULT: 15/15 PASS（SKIP 0）`，退出码 0（2026-12-12）。跑批时发现主仓 `scripts/acceptance/run.mjs` 被外部会话误删（工作区未暂存删除，git 历史里该文件从未被任何提交删除），`git restore scripts/acceptance/run.mjs` 恢复后复跑全绿。
- 新建 capability Purpose 核对：不适用（只改既有 `harness`，无新建 living spec）。
